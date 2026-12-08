import type * as vscode from "vscode";
import { getHoppscotchConfig, getValidHoppscotchAccessToken } from "./auth";
import {
  CREATE_CHILD_TEAM_COLLECTION_MUTATION,
  CREATE_GQL_USER_REQUEST_MUTATION,
  CREATE_REST_USER_REQUEST_MUTATION,
  CREATE_ROOT_TEAM_COLLECTION_MUTATION,
  CREATE_TEAM_ENVIRONMENT_MUTATION,
  CREATE_TEAM_REQUEST_MUTATION,
  CREATE_USER_ENVIRONMENT_MUTATION,
  DELETE_TEAM_COLLECTION_MUTATION,
  DELETE_TEAM_ENVIRONMENT_MUTATION,
  DELETE_TEAM_REQUEST_MUTATION,
  DELETE_USER_COLLECTION_MUTATION,
  DELETE_USER_ENVIRONMENT_MUTATION,
  DELETE_USER_REQUEST_MUTATION,
  EXPORT_TEAM_COLLECTIONS_JSON_QUERY,
  EXPORT_USER_COLLECTIONS_JSON_QUERY,
  ME_QUERY,
  MY_TEAMS_QUERY,
  TEAM_ENVIRONMENTS_QUERY,
  UPDATE_GQL_USER_REQUEST_MUTATION,
  UPDATE_REST_USER_REQUEST_MUTATION,
  UPDATE_TEAM_COLLECTION_MUTATION,
  UPDATE_TEAM_ENVIRONMENT_MUTATION,
  UPDATE_TEAM_REQUEST_MUTATION,
  UPDATE_USER_COLLECTION_MUTATION,
  UPDATE_USER_ENVIRONMENT_MUTATION,
  USER_ENVIRONMENTS_QUERY,
} from "./graphql";
import type {
  HoppscotchEnvironment,
  HoppscotchTeam,
  HoppscotchUser,
} from "./types";

interface GraphQLResponse<T> {
  data?: T;
  errors?: Array<{ message: string }>;
}

export class HoppscotchGraphQLClient {
  constructor(private readonly context: vscode.ExtensionContext) {}

  private async request<T>(
    query: string,
    variables?: Record<string, unknown>,
  ): Promise<T> {
    const { accessToken, session } = await getValidHoppscotchAccessToken(
      this.context,
    );

    const config = getHoppscotchConfig();
    const graphqlUrl = `${(session.backendUrl || config.backendUrl).replace(/\/+$/, "")}/graphql`;

    const response = await fetch(graphqlUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${accessToken}`,
      },
      body: JSON.stringify({ query, variables }),
    });

    if (!response.ok) {
      const text = await response.text().catch(() => "");
      throw new Error(
        `Hoppscotch GraphQL request failed (${response.status}): ${text || response.statusText}`,
      );
    }

    const payload = (await response.json()) as GraphQLResponse<T>;
    if (payload.errors && payload.errors.length > 0) {
      throw new Error(payload.errors.map((err) => err.message).join("; "));
    }

    if (!payload.data) {
      throw new Error("Hoppscotch GraphQL response did not contain data");
    }

    return payload.data;
  }

  async getMe(): Promise<HoppscotchUser | null> {
    const data = await this.request<{ me: HoppscotchUser | null }>(ME_QUERY);
    return data.me;
  }

  async getMyTeams(): Promise<HoppscotchTeam[]> {
    const data = await this.request<{ myTeams: HoppscotchTeam[] }>(
      MY_TEAMS_QUERY,
    );
    return data.myTeams || [];
  }

  async exportPersonalCollectionsJson(
    collectionType: "REST" | "GQL",
  ): Promise<string> {
    const data = await this.request<{
      exportUserCollectionsToJSON: { exportedCollection: string };
    }>(EXPORT_USER_COLLECTIONS_JSON_QUERY, { collectionType });
    return data.exportUserCollectionsToJSON?.exportedCollection || "[]";
  }

  async exportTeamCollectionsJson(teamID: string): Promise<string> {
    const data = await this.request<{
      exportCollectionsToJSON: string;
    }>(EXPORT_TEAM_COLLECTIONS_JSON_QUERY, { teamID });
    return data.exportCollectionsToJSON || "[]";
  }

  async getUserEnvironments(): Promise<HoppscotchEnvironment[]> {
    const data = await this.request<{
      me: { environments?: HoppscotchEnvironment[] } | null;
    }>(USER_ENVIRONMENTS_QUERY);
    return data.me?.environments || [];
  }

  async getTeamEnvironments(teamID: string): Promise<HoppscotchEnvironment[]> {
    const data = await this.request<{
      team: { teamEnvironments?: HoppscotchEnvironment[] } | null;
    }>(TEAM_ENVIRONMENTS_QUERY, { teamID });
    return data.team?.teamEnvironments || [];
  }

  async createUserCollection(
    title: string,
    parentID?: string,
    protocol: "REST" | "GQL" = "REST",
  ): Promise<{ id: string; title: string }> {
    const field = `create${protocol}${parentID ? "Child" : "Root"}UserCollection`;
    const parentType = parentID ? ", $parentID: ID!" : "";
    const parentArgument = parentID
      ? ", parentUserCollectionID: $parentID"
      : "";
    const result = await this.request<
      Record<string, { id: string; title: string }>
    >(
      `mutation CreateCollection($title: String!${parentType}) {
        ${field}(title: $title${parentArgument}) { id title }
      }`,
      { title, ...(parentID ? { parentID } : {}) },
    );
    return result[field];
  }

  async moveCollection(id: string, parent: string | undefined, team: boolean) {
    await this.request(
      team
        ? "mutation Move($id: ID!, $parent: ID) { moveCollection(collectionID: $id, parentCollectionID: $parent) { id } }"
        : "mutation Move($id: ID!, $parent: ID) { moveUserCollection(userCollectionID: $id, destCollectionID: $parent) { id } }",
      { id, parent },
    );
  }

  async orderCollection(id: string, next: string | undefined, team: boolean) {
    await this.request(
      team
        ? "mutation Order($id: ID!, $next: ID) { updateCollectionOrder(collectionID: $id, destCollID: $next) }"
        : "mutation Order($id: ID!, $next: ID) { updateUserCollectionOrder(collectionID: $id, nextCollectionID: $next) }",
      { id, next },
    );
  }

  async positionRequest(
    id: string,
    source: string,
    destination: string,
    next: string | undefined,
    team: boolean,
  ) {
    if (team && source === destination) {
      await this.request(
        "mutation Order($id: ID!, $destination: ID!, $next: ID) { updateLookUpRequestOrder(requestID: $id, collectionID: $destination, nextRequestID: $next) }",
        { id, destination, next },
      );
      return;
    }
    await this.request(
      team
        ? "mutation Move($id: ID!, $source: ID!, $destination: ID!, $next: ID) { moveRequest(requestID: $id, srcCollID: $source, destCollID: $destination, nextRequestID: $next) { id } }"
        : "mutation Move($id: ID!, $source: ID!, $destination: ID!, $next: ID) { moveUserRequest(requestID: $id, sourceCollectionID: $source, destinationCollectionID: $destination, nextRequestID: $next) { id } }",
      { id, source, destination, next },
    );
  }

  async updateUserCollection(
    userCollectionID: string,
    newTitle: string,
  ): Promise<void> {
    await this.request(UPDATE_USER_COLLECTION_MUTATION, {
      userCollectionID,
      newTitle,
    });
  }

  async deleteUserCollection(userCollectionID: string): Promise<void> {
    await this.request(DELETE_USER_COLLECTION_MUTATION, { userCollectionID });
  }

  async createTeamCollection(
    teamID: string,
    title: string,
    parentCollectionID?: string,
  ): Promise<{ id: string; title: string }> {
    if (parentCollectionID) {
      const data = await this.request<{
        createChildCollection: { id: string; title: string };
      }>(CREATE_CHILD_TEAM_COLLECTION_MUTATION, {
        collectionID: parentCollectionID,
        title,
      });
      return data.createChildCollection;
    }
    const data = await this.request<{
      createRootCollection: { id: string; title: string };
    }>(CREATE_ROOT_TEAM_COLLECTION_MUTATION, { teamID, title });
    return data.createRootCollection;
  }

  async updateTeamCollection(
    collectionID: string,
    newTitle: string,
  ): Promise<void> {
    await this.request(UPDATE_TEAM_COLLECTION_MUTATION, {
      collectionID,
      newTitle,
    });
  }

  async deleteTeamCollection(collectionID: string): Promise<void> {
    await this.request(DELETE_TEAM_COLLECTION_MUTATION, { collectionID });
  }

  async createUserRequest(
    collectionID: string,
    title: string,
    request: string,
    type: "REST" | "GQL",
  ): Promise<{ id: string; title: string }> {
    if (type === "GQL") {
      const data = await this.request<{
        createGQLUserRequest: { id: string; title: string };
      }>(CREATE_GQL_USER_REQUEST_MUTATION, { collectionID, title, request });
      return data.createGQLUserRequest;
    }
    const data = await this.request<{
      createRESTUserRequest: { id: string; title: string };
    }>(CREATE_REST_USER_REQUEST_MUTATION, { collectionID, title, request });
    return data.createRESTUserRequest;
  }

  async updateUserRequest(
    id: string,
    title: string,
    request: string,
    type: "REST" | "GQL",
  ): Promise<void> {
    if (type === "GQL") {
      await this.request(UPDATE_GQL_USER_REQUEST_MUTATION, {
        id,
        title,
        request,
      });
      return;
    }
    await this.request(UPDATE_REST_USER_REQUEST_MUTATION, {
      id,
      title,
      request,
    });
  }

  async deleteUserRequest(id: string): Promise<void> {
    await this.request(DELETE_USER_REQUEST_MUTATION, { id });
  }

  async createTeamRequest(
    teamID: string,
    collectionID: string,
    title: string,
    request: string,
  ): Promise<{ id: string; title: string }> {
    const data = await this.request<{
      createRequestInCollection: { id: string; title: string };
    }>(CREATE_TEAM_REQUEST_MUTATION, { collectionID, teamID, title, request });
    return data.createRequestInCollection;
  }

  async updateTeamRequest(
    requestID: string,
    title: string,
    request: string,
  ): Promise<void> {
    await this.request(UPDATE_TEAM_REQUEST_MUTATION, {
      requestID,
      title,
      request,
    });
  }

  async deleteTeamRequest(requestID: string): Promise<void> {
    await this.request(DELETE_TEAM_REQUEST_MUTATION, { requestID });
  }

  async createUserEnvironment(
    name: string,
    variables: string,
  ): Promise<{ id: string; name: string }> {
    const data = await this.request<{
      createUserEnvironment: { id: string; name: string };
    }>(CREATE_USER_ENVIRONMENT_MUTATION, { name, variables });
    return data.createUserEnvironment;
  }

  async updateUserEnvironment(
    id: string,
    name: string,
    variables: string,
  ): Promise<void> {
    await this.request(UPDATE_USER_ENVIRONMENT_MUTATION, {
      id,
      name,
      variables,
    });
  }

  async deleteUserEnvironment(id: string): Promise<void> {
    await this.request(DELETE_USER_ENVIRONMENT_MUTATION, { id });
  }

  async createTeamEnvironment(
    teamID: string,
    name: string,
    variables: string,
  ): Promise<{ id: string; name: string }> {
    const data = await this.request<{
      createTeamEnvironment: { id: string; name: string };
    }>(CREATE_TEAM_ENVIRONMENT_MUTATION, { teamID, name, variables });
    return data.createTeamEnvironment;
  }

  async updateTeamEnvironment(
    id: string,
    name: string,
    variables: string,
  ): Promise<void> {
    await this.request(UPDATE_TEAM_ENVIRONMENT_MUTATION, {
      id,
      name,
      variables,
    });
  }

  async deleteTeamEnvironment(id: string): Promise<void> {
    await this.request(DELETE_TEAM_ENVIRONMENT_MUTATION, { id });
  }
}
