import assert from "node:assert/strict";
import { getSession } from "../src/lib/session";

const session = getSession();
Object.setPrototypeOf(session.backend, Object.prototype);
Object.setPrototypeOf(session.wizard, Object.prototype);
Object.setPrototypeOf(session, Object.prototype);

const refreshed = getSession();
assert.equal(refreshed, session, "HMR keeps the active session instance");
assert.equal(typeof refreshed.deleteRow, "function", "new session methods are available");
assert.equal(typeof refreshed.backend.formulaRows, "function", "new backend methods are available");
assert.equal(typeof refreshed.wizard.view, "function", "new wizard methods are available");
console.log("session HMR refresh OK");
