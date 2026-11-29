import { bearerToken, equalSecret } from "./secrets.js";
import { describeDevice } from "./auth-email.js";
import { mentorEmailKinds } from "../src/data/mentor-email.js";
import { createOperations, logFailure } from "./operations.js";
import { resolve, dirname } from "node:path";
import { randomUUID } from "node:crypto";
import {
  createWorkspace,
  WorkspaceError,
  profilePhotoFields,
} from "./workspace.js";
import { encode } from "../src/state/serialization.js";
import { configuration } from "./config.js";
import { readBody, inspectFile, inspectAvatar } from "./files.js";
import { diskBlobs } from "./blobs.js";
import { fetchDummyUsers } from "./sample-accounts.js";
import { StorageConflict } from "./firestore-storage.js";
import { createEventStreams } from "./events.js";
import { restRoute } from "./rest.js";
import { createHolidays } from "./holidays.js";
import {
  attemptEmail,
  clientAddress,
  createAttemptLimiter,
} from "./rate-limit.js";

// `storage` and `blobs` replace the local database and uploads folder on a
// hosted deployment (server/firebase.js).
export function createApi({
  config = configuration(),
  file = config.file,
  authAttemptsPerMinute = 30,
  authAttemptsPerEmailPerMinute = 10,
  storage,
  blobs = diskBlobs(resolve(dirname(file), "uploads")),
  // Reaches DummyJSON for sample accounts; tests pass a stand-in.
  sampleFetch = globalThis.fetch,
  // Reaches Nager.Date for public holidays; tests pass a stand-in.
  holidayFetch = globalThis.fetch,
} = {}) {
  const holidays = createHolidays({ fetch: holidayFetch });
  const workspace = createWorkspace(file, {
    ...config,
    ...(storage ? { storage } : {}),
    holidays,
  });
  const operations = createOperations(config, () => workspace.health());
  // Pushes "the workspace changed" to open tabs (server/events.js).
  const streams = createEventStreams(workspace);
  const allowAttempt = createAttemptLimiter();
  const handle = async function handle(req, res, next) {
    const url = new URL(req.url, "http://localhost");
    if (!url.pathname.startsWith("/api/")) return next?.();
    res.setHeader("Content-Type", "application/json; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.setHeader("X-Content-Type-Options", "nosniff");
    const send = (status, body) => {
      res.statusCode = status;
      res.end(encode(body));
    };
    // Changes must come from the workspace's own pages (or an allowed origin).
    const foreignOrigin = () =>
      req.headers.origin &&
      req.headers.origin !== `http://${req.headers.host}` &&
      req.headers.origin !== `https://${req.headers.host}` &&
      !config.allowedOrigins.includes(req.headers.origin);
    const readJson = async () => {
      if (!req.headers["content-type"]?.startsWith("application/json"))
        throw new WorkspaceError("Send JSON data.", 415);
      let input;
      try {
        input = JSON.parse(
          (await readBody(req, 65536)).toString("utf8") || "{}",
        );
      } catch (error) {
        if (error.status) throw error;
        throw new WorkspaceError("Invalid JSON submission.");
      }
      if (!input || typeof input !== "object" || Array.isArray(input))
        throw new WorkspaceError("Invalid submission.");
      return input;
    };
    try {
      // Pick up changes from any other server sharing this database first.
      workspace.refresh();
      const token = req.headers.authorization?.replace(/^Bearer /, "");
      if (req.method === "POST" && url.pathname === "/api/payments/webhook") {
        const body = (await readBody(req, 65536)).toString("utf8");
        return send(
          200,
          workspace.paymentWebhook(body, req.headers["x-payment-signature"]),
        );
      }
      if (req.method === "GET" && url.pathname === "/api/health") {
        const health = operations.health();
        return send(health.ok ? 200 : 503, health);
      }
      if (
        url.pathname === "/api/email/brevo-webhook" &&
        req.method === "POST"
      ) {
        if (
          !config.brevoWebhookSecret ||
          !equalSecret(
            bearerToken(req.headers.authorization),
            config.brevoWebhookSecret,
          )
        )
          throw new WorkspaceError("Webhook authentication required.", 403);
        let data;
        try {
          data = JSON.parse((await readBody(req, 65536)).toString("utf8"));
        } catch (error) {
          if (error.status) throw error;
          throw new WorkspaceError("Invalid email webhook.");
        }
        return send(
          200,
          workspace.emailWebhook(req.headers.authorization, data),
        );
      }
      if (
        url.pathname === "/api/email/unsubscribe" &&
        ["GET", "POST"].includes(req.method)
      ) {
        const unsubscribe = url.searchParams.get("token");
        const confirmed = req.method === "POST";
        const { kind } = workspace.emailUnsubscribe(unsubscribe, confirmed);
        res.setHeader("Content-Type", "text/html; charset=utf-8");
        res.setHeader(
          "Content-Security-Policy",
          "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
        );
        const title = confirmed
          ? "Email preference saved"
          : "Confirm unsubscribe";
        const form = confirmed
          ? ""
          : `<form method="post" action="/api/email/unsubscribe?token=${encodeURIComponent(unsubscribe)}"><button>Unsubscribe</button></form>`;
        return res.end(
          `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${title}</title><h1>${title}</h1><p>${mentorEmailKinds[kind]}</p>${form}</html>`,
        );
      }
      const calendarRoute = /^\/api\/calendar\/([0-9a-f]{64})\.ics$/.exec(
        url.pathname,
      );
      if (req.method === "GET" && calendarRoute) {
        const selected = url.searchParams.get("session");
        const calendar = workspace.calendar(calendarRoute[1], selected);
        res.setHeader("Content-Type", "text/calendar; charset=utf-8");
        if (selected)
          res.setHeader(
            "Content-Disposition",
            'attachment; filename="synergy-session.ics"',
          );
        return res.end(calendar);
      }
      const fileRoute = /^\/api\/files\/([0-9a-f-]{36})$/.exec(url.pathname);
      const avatarRoute = /^\/api\/avatars\/([0-9a-f-]{36})$/.exec(
        url.pathname,
      );
      if (req.method === "GET" && avatarRoute) {
        const metadata = workspace.avatarFor(token, avatarRoute[1]);
        let bytes;
        try {
          bytes = await blobs.read(metadata.id);
        } catch {
          throw new WorkspaceError("Profile photo unavailable.", 404);
        }
        res.setHeader("Content-Type", "image/webp");
        res.setHeader("Content-Security-Policy", "default-src 'none'");
        return res.end(bytes);
      }
      if (req.method === "GET" && fileRoute) {
        const metadata = workspace.fileFor(token, fileRoute[1]);
        let bytes;
        try {
          bytes = await blobs.read(metadata.id);
        } catch {
          throw new WorkspaceError(
            "File unavailable on the server. Please ask your partner to upload it again.",
            404,
          );
        }
        res.setHeader("Content-Type", metadata.type);
        res.setHeader(
          "Content-Disposition",
          `attachment; filename*=UTF-8''${encodeURIComponent(metadata.name).replace(/['()*]/g, (char) => "%" + char.charCodeAt(0).toString(16))}`,
        );
        res.setHeader("Content-Security-Policy", "sandbox");
        return res.end(bytes);
      }
      if (req.method === "GET" && url.pathname === "/api/capabilities")
        return send(200, {
          demoMode: Boolean(config.demoMode),
          // Verification, password reset and sign-in alerts by email.
          emailAuth: config.emailProvider === "brevo" && !config.demoMode,
          googleClientId: config.googleClientId || "",
        });
      if (req.method === "GET" && url.pathname === "/api/account")
        return send(200, workspace.accounts.settings(token));
      if (req.method === "GET" && url.pathname === "/api/account/export") {
        res.setHeader(
          "Content-Disposition",
          'attachment; filename="synergy-account.json"',
        );
        return send(200, workspace.accounts.export(token));
      }
      if (req.method === "GET" && url.pathname === "/api/state")
        return send(
          200,
          workspace.poll(
            token,
            url.searchParams.get("role") || undefined,
            url.searchParams.get("since"),
            url.searchParams.get("key"),
          ),
        );
      // Sample accounts (server/sample-accounts.js). Anyone signed in adds a
      // few private ones, shown only in their own Matches, and sees and
      // changes only those; moderators also add and manage ones for everyone.
      //   GET    /api/sample-accounts       list the ones you manage
      //   GET    /api/sample-accounts/:id   read one
      //   POST   /api/sample-accounts       { role, count, visibility }
      //                                     imports from DummyJSON
      //   PUT    /api/sample-accounts/:id   edit name and profile fields
      //   DELETE /api/sample-accounts/:id   delete one
      const sampleRoute =
        /^\/api\/sample-accounts(?:\/([A-Za-z0-9-]{1,80}))?$/.exec(
          url.pathname,
        );
      if (sampleRoute) {
        const id = sampleRoute[1];
        const samples = workspace.sampleAccounts;
        const allowed = id
          ? ["GET", "PUT", "PATCH", "DELETE"]
          : ["GET", "POST"];
        if (!allowed.includes(req.method)) {
          res.setHeader("Allow", allowed.join(", "));
          return send(405, { error: `Use ${allowed.join(", ")} here.` });
        }
        if (req.method === "GET")
          return send(200, id ? samples.read(token, id) : samples.list(token));
        if (foreignOrigin())
          return send(403, { error: "Use the same origin as the workspace." });
        // Checked before anything is read or fetched.
        samples.authorize(token);
        if (req.method === "DELETE")
          return send(200, samples.remove(token, id));
        const input = await readJson();
        if (id)
          return send(200, samples.update(token, id, input.values ?? input));
        const role = samples.role(input.role);
        const { account, ownerId, count } = samples.plan(token, input);
        // DummyJSON is someone else's free service: a few imports a minute.
        if (!allowAttempt([[`sample-import:${account.id}`, 6]]))
          return send(429, {
            error: "That's a lot of imports at once. Try again in a minute.",
          });
        let users;
        try {
          users = await fetchDummyUsers(count, {
            fetch: sampleFetch,
            skipIds: samples.importedIds(role, ownerId),
          });
        } catch (error) {
          throw new WorkspaceError(error.message, 502);
        }
        if (!users.length)
          throw new WorkspaceError(
            "Everyone DummyJSON offered is already a sample account. Delete some, then try again.",
            409,
          );
        return send(201, samples.create(token, role, users, ownerId));
      }
      // Matches, profile, rooms and Updates as resources (server/rest.js).
      const resource = await restRoute({
        holidays,
        req,
        url,
        token,
        workspace,
        readJson,
        foreignOrigin,
      });
      if (resource) {
        for (const [key, value] of Object.entries(resource.headers || {}))
          res.setHeader(key, value);
        return send(resource.status, resource.body);
      }
      if (req.method !== "POST")
        return send(404, { error: "Endpoint unavailable." });
      if (foreignOrigin())
        return send(403, { error: "Use the same origin as the workspace." });
      if (url.pathname === "/api/upload") {
        const input = {
          role: url.searchParams.get("role"),
          activeRoomId: url.searchParams.get("room"),
          id: url.searchParams.get("milestone"),
        };
        workspace.authorizeUpload(token, input);
        const bytes = await readBody(req, config.maxFileBytes);
        let name;
        try {
          name = decodeURIComponent(req.headers["x-file-name"] || "");
        } catch {
          throw new WorkspaceError("Invalid file name.");
        }
        const metadata = { id: randomUUID(), ...inspectFile(name, bytes) };
        workspace.authorizeUpload(token, input, bytes.length);
        await blobs.write(metadata.id, bytes);
        try {
          return send(200, workspace.attachFile(token, input, metadata));
        } catch (error) {
          try {
            await blobs.remove(metadata.id);
          } catch {
            /* Keep original error. */
          }
          throw error;
        }
      }
      if (!req.headers["content-type"]?.startsWith("application/json"))
        return send(415, { error: "Send JSON data." });
      const body = (
        await readBody(
          req,
          // Room for two photos: the startup logo and the founder's photo.
          url.pathname === "/api/profile" ? 14 * 1024 * 1024 : 65536,
        )
      ).toString("utf8");
      let input;
      try {
        input = JSON.parse(body || "{}");
      } catch {
        return send(400, { error: "Invalid JSON submission." });
      }
      if (!input || typeof input !== "object" || Array.isArray(input))
        return send(400, { error: "Invalid submission." });
      if (
        ["/api/login", "/api/demo", "/api/signup"].includes(url.pathname) ||
        url.pathname.startsWith("/api/account/") ||
        url.pathname.startsWith("/api/auth/")
      ) {
        const email = attemptEmail(input);
        const limits = [
          [
            `${clientAddress(req, config.clientIpHeader)}:${url.pathname}`,
            authAttemptsPerMinute,
          ],
        ];
        if (email)
          limits.push([
            `email:${email}:${url.pathname}`,
            authAttemptsPerEmailPerMinute,
          ]);
        if (!allowAttempt(limits))
          return send(429, {
            error: "Too many sign-in attempts. Try again in a minute.",
          });
        if (url.pathname === "/api/demo")
          return send(
            200,
            await workspace.openDemoAsync(
              input.role,
              "email" in input || "password" in input
                ? {
                    email: input.email,
                    password: input.password,
                    confirmRoleSwitch: input.confirmRoleSwitch === true,
                  }
                : undefined,
            ),
          );
        if (url.pathname.startsWith("/api/account/")) {
          if (url.pathname === "/api/account/visibility")
            return send(
              200,
              workspace.accounts.visibility(token, input.visible),
            );
          if (url.pathname === "/api/account/block")
            return send(
              200,
              workspace.accounts.block(token, input.accountId, input.blocked),
            );
          await workspace.accounts.password(token, input.password);
          if (url.pathname === "/api/account/sessions/revoke")
            return send(200, workspace.accounts.revoke(token, input.id));
          if (url.pathname === "/api/account/delete") {
            if (input.confirmation !== "DELETE")
              throw new WorkspaceError(
                "Type DELETE to confirm account deletion.",
              );
            return send(200, workspace.accounts.delete(token));
          }
          return send(404, { error: "Endpoint unavailable." });
        }
        if (url.pathname === "/api/auth/verify")
          return send(200, workspace.verifyEmail(input.token));
        if (url.pathname === "/api/auth/resend")
          return send(200, workspace.resendVerification(token));
        if (url.pathname === "/api/auth/forgot")
          return send(200, workspace.requestPasswordReset(input.email));
        if (url.pathname === "/api/auth/reset")
          return send(
            200,
            await workspace.resetPasswordAsync(input.token, input.password),
          );
        if (url.pathname.startsWith("/api/auth/"))
          return send(404, { error: "Endpoint unavailable." });
        const result = await workspace.loginAsync(
          input,
          url.pathname === "/api/signup",
          { device: describeDevice(req.headers["user-agent"]) },
        );
        return send(200, result);
      }
      if (url.pathname === "/api/logout") {
        workspace.logout(token);
        return send(200, { ok: true });
      }
      if (url.pathname === "/api/profile") {
        workspace.authorizeProfile(token, input);
        // A save can carry a new startup logo (image) and, for founders, a
        // new photo of the founder (personImage).
        const fields = profilePhotoFields.filter(
          (key) =>
            (key === "image" || input.role === "founder") &&
            input.values?.[key]?.startsWith("data:"),
        );
        if (!fields.length) return send(200, workspace.act(token, input));
        const photos = [];
        for (const field of fields)
          photos.push({
            field,
            bytes: await inspectAvatar(input.values[field]),
          });
        // Authentication/ownership is checked again after asynchronous decoding.
        workspace.authorizeProfile(
          token,
          input,
          photos.reduce((sum, photo) => sum + photo.bytes.length, 0),
        );
        const avatars = {};
        const written = [];
        const discard = async (keep) => {
          for (const metadata of written)
            try {
              if (!keep(metadata)) await blobs.remove(metadata.id);
            } catch {
              /* Preserve the original outcome. */
            }
        };
        try {
          for (const { field, bytes } of photos) {
            const metadata = {
              id: randomUUID(),
              name: "profile.webp",
              type: "image/webp",
              size: bytes.length,
              field,
            };
            await blobs.write(metadata.id, bytes);
            written.push(metadata);
            avatars[field] = metadata;
          }
          const result = workspace.saveProfile(token, input, avatars);
          if (result.state.formErrors) await discard(() => false);
          return send(200, result);
        } catch (error) {
          // A response/notification write can fail after the profile commit.
          // Keep bytes when the committed profile already references them.
          await discard((metadata) => workspace.avatarStored(metadata.id));
          throw error;
        }
      }
      if (url.pathname === "/api/action") {
        // Opening an Office Hours slot checks public holidays, which come
        // from Nager.Date: fetch them (or find them cached) first.
        const plan = workspace.holidayPlan(token, input);
        if (plan) await holidays.prefetch(plan.country, plan.dates);
        return send(200, workspace.act(token, input));
      }
      return send(404, { error: "Endpoint unavailable." });
    } catch (error) {
      if (!(error instanceof WorkspaceError) || error.status >= 500) {
        operations.invalidate();
        logFailure("workspace_request_failed", error);
      }
      return send(error.status || 500, {
        error:
          error instanceof WorkspaceError
            ? error.message
            : "Could not save the workspace. Please try again.",
        fields: error.fields,
        ...(error instanceof WorkspaceError ? error.data : undefined),
      });
    }
  };
  // Local storage saves synchronously inside each workspace call. Hosted
  // storage (Firestore) saves asynchronously, so there each request and each
  // minute tick runs on its own: it starts from the latest saved data, and a
  // request's reply is held until its changes are saved. A refused or failed
  // save replaces the reply with an error, so nobody is told something was
  // saved when it was not.
  let queue = Promise.resolve();
  const inTurn = (task) => {
    const run = queue.then(async () => {
      try {
        await workspace.storage.pull();
        await task();
        // Sign-in emails started meanwhile, then everything that changed.
        await workspace.settle();
        await workspace.storage.flush();
      } catch (error) {
        workspace.reload();
        throw error;
      }
    });
    queue = run.catch(() => {});
    return run;
  };
  async function hosted(req, res, next) {
    const end = res.end.bind(res);
    let reply = null;
    res.end = (...args) => {
      reply = args;
      return res;
    };
    try {
      await inTurn(() => handle(req, res, next));
    } catch (error) {
      const conflict = error instanceof StorageConflict;
      if (!conflict) {
        operations.invalidate();
        logFailure("workspace_save_failed", error);
      }
      res.removeHeader("Content-Disposition");
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.statusCode = conflict ? 409 : 503;
      reply = [
        encode({
          error: conflict
            ? "Someone else saved at the same moment. Please try again."
            : "Could not save the workspace. Please try again.",
        }),
      ];
    } finally {
      res.end = end;
      if (reply) end(...reply);
    }
  }
  // The change stream stays open, so it never joins the hosted save queue
  // (that would hold every request behind it).
  function events(req, res) {
    if (req.method !== "GET") {
      res.writeHead(405, {
        Allow: "GET",
        "Content-Type": "application/json; charset=utf-8",
      });
      return res.end(encode({ error: "Use GET here." }));
    }
    if (!workspace.storage.remote) workspace.refresh();
    return streams.open(req, res, bearerToken(req.headers.authorization));
  }
  const api = async function api(req, res, next) {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/api/events") return events(req, res);
    if (!workspace.storage.remote) return handle(req, res, next);
    if (!path.startsWith("/api/")) return next?.();
    return hosted(req, res, next);
  };
  // Open streams would otherwise keep a closing server waiting.
  api.endStreams = () => streams.close();
  api.close = () => {
    streams.close();
    workspace.close();
  };
  api.runOperations = () => {
    operations.tick();
    const maintain = () => workspace.runMaintenance();
    return (workspace.storage.remote ? inTurn(maintain) : maintain()).catch(
      (error) => logFailure("workspace_maintenance_failed", error),
    );
  };
  return api;
}

export function workspacePlugin() {
  let api;
  const install = (server) => {
    api ||= createApi();
    server.middlewares.use(api);
    const timer = setInterval(() => {
      api.runOperations();
    }, 60000);
    timer.unref();
    server.httpServer?.once("close", () => {
      clearInterval(timer);
      api.close();
    });
  };
  return {
    name: "synergy-workspace",
    configureServer: install,
    configurePreviewServer: install,
  };
}
