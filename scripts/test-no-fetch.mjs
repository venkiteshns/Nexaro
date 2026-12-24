globalThis.fetch = async () => {
  throw new Error("Unmocked fetch is disabled in Nexaro tests.");
};
