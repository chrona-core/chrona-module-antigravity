import { expect, test } from "bun:test";
import { endpoints, registration } from "./schema";

test("[AGY-001] Antigravity declares one text conversation provider and its endpoints", () => {
  expect(registration.id).toBe("antigravity");
  expect(registration.capabilities).toMatchObject({ conversation: true, resume: true, liveTranscript: true, interactions: true });
  expect(Object.values(registration.endpoints).every(name => Object.hasOwn(endpoints, name))).toBe(true);
});
