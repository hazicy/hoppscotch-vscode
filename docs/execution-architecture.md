# Protocol execution and events

All current execution paths share this boundary:

```text
HTTP / GraphQL / SSE -> HttpAdapter (undici) ---------+
WebSocket ----------> WebSocketAdapter --------------+-> ExecutionService
Socket.IO ----------> SocketIoAdapter --------------+        |
                                                       Host observer
                                                     /              \
                                                 Run state       Webview relay
                                                                      |
                                                             protocolExecutionEvent
                                                                      |
                                                            Protocol-specific views
```

- `packages/contracts/src/execution.ts` defines the event envelope and wire data.
- `packages/core/src/execution/` defines `ProtocolAdapter`, `ExecutionContext` and
  `ExecutionService`. It uses no VS Code, Node or network APIs.
- `packages/runtime/src/{http,websocket,socketio}/` implements protocol execution.
  Socket clients and their proxy/TLS/variable preparation live here, not in the host.
- `apps/extension/src/features/requests/execution/` integrates those adapters with
  the extension host. `http-runner.ts` builds an execution plan from Hoppscotch requests. `websocket-session.ts` and
  `socketio-session.ts` manage adapters by request ID and select the destination
  panel. `prepare-socket-options.ts`, `socket-option-values.ts` and
  `socket-settings.ts` translate project and VS Code settings into runtime input;
  `socket-option-types.ts` defines those host preparation types.
- `apps/extension/src/platform/execution/` creates the shared service and relays
  its events to Webviews. HTTP variables remain scoped to the current run.
- `apps/webviews/src/features/requests/execution/consume-event.ts` consumes the
  common channel. `execution/session.ts` owns execution identity, event sequence
  filtering and terminal states. `execution/useProtocolExecution.ts` connects
  MCP and gRPC events to those rules; `execution/request-actions.ts` starts and
  cancels HTTP requests. HTTP data reducers and SSE parsing live in
  `protocols/http/`; shared socket data reducers live in `protocols/shared/`.
  Protocol-independent response projections live in `response/execution-view.ts`.

Every execution supplies a unique `sessionId`. Core adds `protocolVersion: 1`,
`targetId`, a monotonically increasing per-execution `sequence`, and `timestamp`.
Core emits `session.started`, then adapter events, then `execution.completed`
and `session.closed`. Completion/closure carry `failed` when protocol events or
an exception reported an error. A failed send may report an error while its
connection remains open. Observer exceptions are logged without stopping network
execution or other observers. Publications after session closure are ignored.

HTTP callbacks map to `response.received`, `response.chunk`,
`assertion.completed`, `execution.error`, or `runtime.event`. All callbacks retain
`event.native` so assertions, response bytes and cursor information are
included at the execution boundary. GraphQL and SSE share the undici transport. `response.chunk` represents raw response data, not parsed
SSE messages.

Sockets publish `connection.opened`, `connection.closed`, `message.received`,
`message.sent`, and `execution.error` with protocol-specific `event.result`.
Socket.IO additionally publishes `ack.received` and `subscriptions.updated`,
including initial subscriptions and subsequent additions/removals. Cancellation
closes the protocol client. A replacement connection receives a new adapter and
session ID; the host suppresses the previous connection's events. The Webview
also rejects events for replaced sessions and duplicate/out-of-order sequence
numbers. Closing a panel cancels its socket adapters.

Each editor owns its execution lifecycle. A new send in the same editor
cancels its previous run. gRPC, MCP, WebSocket and Socket.IO use temporary
panels, with connections and request drafts scoped to the panel.

`pnpm test:unit` covers execution lifecycle, HTTP and GraphQL requests, SSE,
QuickJS assertions, cancellation, and realtime protocol round trips.
