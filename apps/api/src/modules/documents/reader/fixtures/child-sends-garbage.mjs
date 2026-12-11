// A test stand-in for the reader's child: its one message is not a result.
process.once("message", () => {
  process.send({ type: "result", outcome: "read", pages: "not a list" });
  setInterval(() => undefined, 1_000);
});
