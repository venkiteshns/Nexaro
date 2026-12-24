export function installProviderMocks(t, { http = new Map(), aws, cloudinary } = {}) {
  t.mock.method(globalThis, "fetch", async (input, init) => {
    const request = new Request(input, init);
    const route = `${request.method} ${request.url}`;
    const respond = http.get(route);
    if (!respond) throw new Error("Unexpected provider HTTP request in test.");
    return respond(request);
  });

  if (aws) {
    t.mock.method(aws.client, "send", async (command) => {
      if (!aws.respond) throw new Error("Unexpected S3 command in test.");
      return aws.respond(command);
    });
  }

  if (cloudinary) {
    for (const method of ["upload", "destroy"]) {
      const respond = cloudinary[method];
      t.mock.method(cloudinary.uploader, method, async (...args) => {
        if (!respond) throw new Error(`Unexpected Cloudinary ${method} in test.`);
        return respond(...args);
      });
    }
  }
}
