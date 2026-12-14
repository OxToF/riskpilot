import { test } from "node:test";
import assert from "node:assert/strict";
import { checkRpcRequest, MAX_RPC_BODY } from "./rpc-proxy.ts";

const call = (method: string, params: unknown = []) => JSON.stringify({ jsonrpc: "2.0", id: 7, method, params });

test("rpc proxy forwards the calls a swap needs", () => {
  for (const m of ["sendTransaction", "getSignatureStatuses", "getBlockHeight", "getTransaction", "getLatestBlockhash"]) {
    const c = checkRpcRequest(call(m));
    assert.equal(c.ok, true, m);
    if (c.ok) assert.equal(JSON.parse(c.body).method, m);
  }
});

test("rpc proxy refuses everything else", () => {
  assert.equal(checkRpcRequest(call("getProgramAccounts")).ok, false);
  assert.equal(checkRpcRequest(call("requestAirdrop")).ok, false);
  assert.equal(checkRpcRequest(JSON.stringify([JSON.parse(call("getBlockHeight"))])).ok, false); // batch
  assert.equal(checkRpcRequest("not json").ok, false);
  assert.equal(checkRpcRequest(call("getBlockHeight", { a: 1 })).ok, false);
  assert.equal(checkRpcRequest(JSON.stringify({ method: "getBlockHeight" })).ok, false);
  assert.equal(checkRpcRequest("x".repeat(MAX_RPC_BODY + 1)).ok, false);
});
