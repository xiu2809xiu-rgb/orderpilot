import { beforeAll, describe, expect, it } from "vitest";
import i18n from "@/i18n";
import { errorBody } from "@/test/fixtures";
import {
  AnotherPersonError,
  ApiError,
  ContractError,
  NetworkError,
} from "./api/errors";
import { describeError } from "./errors";

beforeAll(async () => {
  await i18n.loadNamespaces(["common"]);
});

const refused = errorBody("FORBIDDEN").error;

describe("what a person is told when a request comes to nothing", () => {
  it.each([
    [
      "the server refused",
      new ApiError(refused.code, refused.message, 403, "trace-1"),
      "You do not have access to this.",
      "trace-1",
    ],
    [
      "nothing answered",
      new NetworkError("offline", "trace-2"),
      "OrderPilot could not reach the server. Check your connection and try again.",
      "trace-2",
    ],
    [
      "the answer was another shape",
      new ContractError("wrong shape", "trace-3"),
      "The server sent an answer this version of the app does not understand.",
      "trace-3",
    ],
    [
      "it was not sent, because the browser is somebody else's now",
      new AnotherPersonError(),
      "This was not sent, because somebody else is signed in to this browser now.",
      undefined,
    ],
    [
      "it is no error of ours",
      new Error("boom"),
      "Something went wrong.",
      undefined,
    ],
  ])("when %s", (_when, error, message, traceId) => {
    expect(describeError(error, i18n.t.bind(i18n))).toEqual({
      message,
      traceId,
    });
  });
});
