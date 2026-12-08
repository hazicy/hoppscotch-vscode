import type { EditorRecord } from "@onapi/shared/requests/record";
import type { HoppGQLRequest, HoppRESTRequest } from "@hoppscotch/data";
import type { HoppscotchGraphQLClient } from "./client";
import {
  mapEditorRequest,
  mapHoppscotchExportedJsonToEditorRecords,
} from "./mapper";

type CollectionType = "REST" | "GQL";
type CollectionRecord = EditorRecord & {
  hoppscotch?: {
    id: string;
    type: CollectionType;
    native?: HoppRESTRequest | HoppGQLRequest;
  };
};

export function isCollectionRecord(
  record: EditorRecord,
): record is CollectionRecord {
  return (
    record.kind === "folder" ||
    record.kind === "api" ||
    record.kind === "graphql"
  );
}

function cloudId(record?: CollectionRecord) {
  return record?.hoppscotch?.id;
}

export async function readCollections(
  client: HoppscotchGraphQLClient,
  teamId?: string,
) {
  if (teamId) {
    return mapHoppscotchExportedJsonToEditorRecords(
      await client.exportTeamCollectionsJson(teamId),
      "rest",
    );
  }
  const [rest, graphql] = await Promise.all([
    client.exportPersonalCollectionsJson("REST"),
    client.exportPersonalCollectionsJson("GQL"),
  ]);
  return [
    ...mapHoppscotchExportedJsonToEditorRecords(rest, "rest"),
    ...mapHoppscotchExportedJsonToEditorRecords(graphql, "gql"),
  ];
}

export function preserveCollectionIds(
  previous: EditorRecord[],
  next: EditorRecord[],
) {
  const ids = new Map(
    previous
      .filter(isCollectionRecord)
      .flatMap((record) =>
        record.hoppscotch ? [[record.hoppscotch.id, record.id] as const] : [],
      ),
  );
  return next.map((record) => ({
    ...record,
    id: ids.get(record.id) ?? record.id,
    parentId: ids.get(record.parentId) ?? record.parentId,
  }));
}

export async function writeCollections(
  client: HoppscotchGraphQLClient,
  teamId: string | undefined,
  previous: CollectionRecord[],
  rows: EditorRecord[],
): Promise<CollectionRecord[]> {
  const records = rows.filter(isCollectionRecord);
  const byId = new Map(records.map((record) => [record.id, record]));
  const before = new Map(previous.map((record) => [record.id, record]));
  const roots = new Map<CollectionType, CollectionRecord>();
  const active = new Set<string>();
  const written = new Set<string>();
  const addFolder = async (
    name: string,
    parent: string | undefined,
    type: CollectionType,
  ) =>
    teamId
      ? client.createTeamCollection(teamId, name, parent)
      : client.createUserCollection(name, parent, type);

  const persist = async (record: CollectionRecord) => {
    if (written.has(record.id)) {
      return;
    }
    if (active.has(record.id)) {
      throw new Error("Circular collection hierarchy");
    }
    active.add(record.id);
    let parent = byId.get(record.parentId);
    if (parent) {
      if (parent.kind !== "folder") {
        throw new Error("Expected a collection parent");
      }
      await persist(parent);
    }
    const prior = before.get(record.id);
    const type =
      record.kind === "graphql"
        ? "GQL"
        : record.kind === "api"
          ? "REST"
          : (parent?.hoppscotch?.type ?? prior?.hoppscotch?.type ?? "REST");
    if (
      !teamId &&
      parent &&
      record.kind !== "folder" &&
      parent.hoppscotch?.type !== type
    ) {
      throw new Error("Choose a collection that matches the request protocol");
    }
    let id = cloudId(prior);
    if (record.kind === "folder") {
      if (id && prior?.parentId !== record.parentId) {
        await client.moveCollection(id, cloudId(parent), !!teamId);
      }
      if (!id) {
        id = (await addFolder(record.name, cloudId(parent), type)).id;
      } else if (prior?.name !== record.name) {
        if (teamId) {
          await client.updateTeamCollection(id, record.name);
        } else {
          await client.updateUserCollection(id, record.name);
        }
      }
      record.hoppscotch = { id, type };
    } else {
      if (!parent) {
        parent =
          roots.get(type) ??
          records.find(
            (candidate) =>
              candidate.kind === "folder" &&
              candidate.parentId === "0" &&
              candidate.name === "OnAPI" &&
              candidate.hoppscotch?.type === type,
          );
        if (!parent) {
          const created = await addFolder("OnAPI", undefined, type);
          parent = {
            id: created.id,
            parentId: "0",
            kind: "folder",
            name: "OnAPI",
            hoppscotch: { id: created.id, type },
          };
          roots.set(type, parent);
          byId.set(parent.id, parent);
        }
        record.parentId = parent.id;
      }
      const destination = cloudId(parent);
      if (!destination) {
        throw new Error("Collection has no cloud ID");
      }
      const edited = mapEditorRequest(
        record as Parameters<typeof mapEditorRequest>[0],
      );
      const priorNative = prior?.hoppscotch?.native;
      const editedDefinition =
        !prior ||
        prior.name !== record.name ||
        !("request" in prior) ||
        !("request" in record) ||
        JSON.stringify(prior.request) !== JSON.stringify(record.request) ||
        JSON.stringify(prior.event) !== JSON.stringify(record.event);
      const native =
        priorNative && !editedDefinition
          ? priorNative
          : ({
              ...priorNative,
              ...edited,
              v: priorNative?.v ?? edited.v,
            } as typeof edited);
      const json = JSON.stringify(native);
      if (!id) {
        const created = teamId
          ? await client.createTeamRequest(
              teamId,
              destination,
              record.name,
              json,
            )
          : await client.createUserRequest(
              destination,
              record.name,
              json,
              type,
            );
        id = created.id;
      } else {
        const source = cloudId(before.get(prior!.parentId));
        if (source && source !== destination) {
          await client.positionRequest(
            id,
            source,
            destination,
            undefined,
            !!teamId,
          );
        }
        if (
          prior?.name !== record.name ||
          JSON.stringify(prior.hoppscotch?.native) !== json
        ) {
          if (teamId) {
            await client.updateTeamRequest(id, record.name, json);
          } else {
            await client.updateUserRequest(id, record.name, json, type);
          }
        }
      }
      record.hoppscotch = { id, type, native };
    }
    active.delete(record.id);
    written.add(record.id);
  };

  for (const record of records) {
    await persist(record);
  }
  for (const record of previous) {
    const id = cloudId(record);
    if (
      !id ||
      byId.has(record.id) ||
      (before.has(record.parentId) && !byId.has(record.parentId))
    ) {
      continue;
    }
    if (record.kind === "folder") {
      if (teamId) {
        await client.deleteTeamCollection(id);
      } else {
        await client.deleteUserCollection(id);
      }
    } else if (teamId) {
      await client.deleteTeamRequest(id);
    } else {
      await client.deleteUserRequest(id);
    }
  }

  const siblings = new Map<string, CollectionRecord[]>();
  for (const record of records) {
    const key = JSON.stringify([
      record.parentId,
      record.hoppscotch?.type,
      record.kind === "folder",
    ]);
    const peers = siblings.get(key) ?? [];
    peers.push(record);
    siblings.set(key, peers);
  }
  for (const peers of siblings.values()) {
    peers.sort((left, right) => (left.sort ?? 0) - (right.sort ?? 0));
    if (
      !peers.some(
        (record) =>
          before.has(record.id) && before.get(record.id)?.sort !== record.sort,
      )
    ) {
      continue;
    }
    for (let index = peers.length - 1; index >= 0; index--) {
      const record = peers[index];
      const id = cloudId(record)!;
      const next = cloudId(peers[index + 1]);
      if (record.kind === "folder") {
        await client.orderCollection(id, next, !!teamId);
      } else {
        const parent = cloudId(byId.get(record.parentId))!;
        await client.positionRequest(id, parent, parent, next, !!teamId);
      }
    }
  }
  return [...roots.values(), ...records];
}
