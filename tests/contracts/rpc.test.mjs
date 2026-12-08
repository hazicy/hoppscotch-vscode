import test from "node:test";
import assert from "node:assert/strict";
import {
  createRpcClient,
  createRpcServer,
} from "../../packages/shared/src/contracts/rpc.ts";

test("typed RPC client and server correlate requests, responses, and errors", async () => {
  let clientReceive;
  const server = createRpcServer(
    {
      ping: ({ value }) => ({ echoed: value }),
      fail: () => {
        throw new Error("boom");
      },
    },
    (response) => {
      clientReceive(response);
    },
  );
  const client = createRpcClient((request) => {
    void server(request);
  });
  clientReceive = client.receive;

  const ok = await client.call("ping", { value: "hoppscotch" });
  assert.deepEqual(ok, { echoed: "hoppscotch" });

  await assert.rejects(() => client.call("fail", {}), /boom/);
  await assert.rejects(() => client.call("missing", {}), /Unknown RPC method/);
  client.dispose();
});
