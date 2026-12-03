// Only Google is mocked: the app still uses its real API and disposable DB.
export async function mockGoogle(page) {
  await page.addInitScript(() => {
    window.googleAuthorizations = 0;
    window.google = {
      accounts: {
        oauth2: {
          hasGrantedAllScopes: () => true,
          initTokenClient: ({ callback }) => ({
            requestAccessToken() {
              window.googleAuthorizations++;
              callback({
                access_token: "browser-test-token",
                expires_in: 3600,
              });
            },
          }),
        },
      },
    };
  });
  await page.route("**/api/**", async (route) => {
    if (new URL(route.request().url()).pathname === "/api/events")
      return route.continue();
    const response = await route.fetch();
    if (!response.headers()["content-type"]?.includes("application/json"))
      return route.fulfill({ response });
    const body = await response.json();
    if (body.state) body.state.integrations.googleClientId = "test-client";
    if (new URL(route.request().url()).pathname === "/api/capabilities")
      body.googleClientId = "test-client";
    await route.fulfill({ response, json: body });
  });
  const tasks = new Map(),
    events = new Map(),
    lists = [];
  let next = 0,
    unauthorized = false;
  await page.route("https://www.googleapis.com/**", async (route) => {
    if (unauthorized) {
      unauthorized = false;
      return route.fulfill({
        status: 401,
        json: { error: { message: "Expired" } },
      });
    }
    const req = route.request(),
      url = new URL(req.url()),
      method = req.method();
    const data = req.postData() ? req.postDataJSON() : null;
    const reply = (body, status = 200) => route.fulfill({ status, json: body });
    if (url.pathname === "/tasks/v1/users/@me/lists") {
      if (method === "POST") {
        const list = { id: "list-1", title: data.title };
        lists.push(list);
        return reply(list);
      }
      return reply({ items: lists });
    }
    const isTask = url.pathname.startsWith("/tasks/v1/lists/");
    const items = isTask ? tasks : events;
    if (method === "GET") return reply({ items: [...items.values()] });
    if (method === "POST") {
      const item = {
        id: `item-${++next}`,
        status: isTask ? "needsAction" : "confirmed",
        ...data,
      };
      items.set(item.id, item);
      return reply(item);
    }
    const id = url.pathname.split("/").at(-1);
    if (method === "DELETE") {
      items.delete(id);
      return route.fulfill({ status: 204, body: "" });
    }
    Object.assign(items.get(id), data);
    return reply(items.get(id));
  });
  return {
    tasks,
    events,
    expire() {
      unauthorized = true;
    },
  };
}
