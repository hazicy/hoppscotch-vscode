import {
  createRpcClient,
  type RequestPanelRpcSchema,
} from "@onapi/shared/contracts/rpc";

let sharedClient: ReturnType<typeof createRpcClient<RequestPanelRpcSchema>> | undefined;

export function getRequestPanelRpcClient() {
  if (!sharedClient) {
    sharedClient = createRpcClient<RequestPanelRpcSchema>(
      (envelope) => {
        (window as any).vscodeApi?.postMessage(envelope);
      },
      { timeoutMs: 30_000 },
    );
    window.addEventListener("message", (event: MessageEvent) => {
      sharedClient?.receive(event.data);
    });
  }
  return sharedClient;
}
