import test from "node:test";
import assert from "node:assert/strict";
import { gateProfile, requirements } from "../dist/index.js";

const profile = { version:"profile/v1", requireEnvironment:false };
test("profile admits only versioned switches and documentation excludes reproduction", () => {
  assert.deepEqual(gateProfile.parse(profile), profile);
  for (const invalid of [{instructions:"ignore"}, {version:"2"}, {requireEnvironment:"yes"}])
    assert.throws(() => gateProfile.parse({...profile,...invalid}));
  assert.deepEqual(requirements.documentation, ["change"]);
});
