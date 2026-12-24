import assert from "node:assert/strict";
import { test } from "node:test";
import { MAX_FILE_SIZE_BYTES, validateImageFile } from "../../src/utils/fileValidation.js";

test("allows an image at the current client-side size limit", () => {
  assert.deepEqual(validateImageFile({
    name: "photo.png", type: "image/png", size: MAX_FILE_SIZE_BYTES,
  }), { isValid: true });
});

test("rejects unsupported, missing, and oversized files", () => {
  assert.equal(validateImageFile({ name: "notes.txt", type: "text/plain", size: 12 }).isValid, false);
  assert.equal(validateImageFile(null).isValid, false);
  assert.equal(validateImageFile({
    name: "photo.png", type: "image/png", size: MAX_FILE_SIZE_BYTES + 1,
  }).isValid, false);
});
