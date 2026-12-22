function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({
    "Content-Type": "application/json; charset=UTF-8",
    "Cache-Control": "no-store"
  });
  for (const [key, value] of Object.entries(extraHeaders)) {
    headers.set(key, value);
  }
  return new Response(JSON.stringify(data), { status, headers });
}

const DEFAULT_SITE_SETTINGS = {
  appName: "InfoSec AI",
  tagline: "AI Chat & Image Generator",
  description: "InfoSec AI एक AI chat और image generator वेबसाइट है। हिंदी और English में सवाल पूछें, AI से मदद लें और अलग-अलग art styles में तस्वीरें बनाएं।",
  welcomeMessage: "नमस्ते! मैं InfoSec AI हूँ। मुझसे कुछ भी पूछो!",
  logoUrl: "/infosec-logo.svg",
  primaryColor: "#914bdb",
  pageBg: "#090611",
  headerBg: "#160d28",
  aiBubbleColor: "#211631"
};

const ADMIN_COOKIE = "infosec_admin_session";
const ADMIN_SESSION_SECONDS = 8 * 60 * 60;
const encoder = new TextEncoder();

function b64url(bytes) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("=", "").replaceAll("+", "-").replaceAll("/", "_");
}

function fromB64url(value) {
  const base64 = value.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - base64.length % 4) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, char => char.charCodeAt(0));
}

async function adminHmacKey(secret) {
  const digest = await crypto.subtle.digest("SHA-256", encoder.encode(secret));
  return crypto.subtle.importKey(
    "raw",
    digest,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign", "verify"]
  );
}

async function createAdminSession(secret) {
  const payload = b64url(encoder.encode(JSON.stringify({
    exp: Math.floor(Date.now() / 1000) + ADMIN_SESSION_SECONDS
  })));
  const key = await adminHmacKey(secret);
  const signature = await crypto.subtle.sign("HMAC", key, encoder.encode(payload));
  return payload + "." + b64url(new Uint8Array(signature));
}

async function hasAdminSession(request, secret) {
  if (!secret) return false;
  const cookieHeader = request.headers.get("Cookie") || "";
  const cookie = cookieHeader
    .split(";")
    .map(part => part.trim())
    .find(part => part.startsWith(ADMIN_COOKIE + "="));
  if (!cookie) return false;

  const parts = cookie.slice(ADMIN_COOKIE.length + 1).split(".");
  if (parts.length !== 2) return false;

  try {
    const payloadBytes = fromB64url(parts[0]);
    const signature = fromB64url(parts[1]);
    const key = await adminHmacKey(secret);
    const valid = await crypto.subtle.verify("HMAC", key, signature, encoder.encode(parts[0]));
    if (!valid) return false;
    const payload = JSON.parse(new TextDecoder().decode(payloadBytes));
    return Number.isInteger(payload.exp) && payload.exp > Math.floor(Date.now() / 1000);
  } catch {
    return false;
  }
}

function sameOriginRequest(request) {
  return request.headers.get("Origin") === new URL(request.url).origin;
}

function constantTimeEqual(left, right) {
  if (left.length !== right.length) return false;
  let difference = 0;
  for (let index = 0; index < left.length; index += 1) {
    difference |= left[index] ^ right[index];
  }
  return difference === 0;
}

async function passwordMatches(provided, expected) {
  const [providedHash, expectedHash] = await Promise.all([
    crypto.subtle.digest("SHA-256", encoder.encode(provided)),
    crypto.subtle.digest("SHA-256", encoder.encode(expected))
  ]);
  return constantTimeEqual(new Uint8Array(providedHash), new Uint8Array(expectedHash));
}

async function readSiteSettings(env) {
  const fallback = { ...DEFAULT_SITE_SETTINGS };
  if (!env.SITE_SETTINGS) return fallback;
  try {
    const stored = await env.SITE_SETTINGS.get("public-settings", "json");
    return stored && typeof stored === "object"
      ? { ...fallback, ...stored }
      : fallback;
  } catch (error) {
    console.error("Could not read site settings from KV:", error?.name || "Error");
    return fallback;
  }
}

function validHexColor(value) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value);
}

function validateSiteSettings(input) {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { error: "Invalid settings format." };
  }

  const stringField = (key, maxLength) => {
    if (typeof input[key] !== "string") return null;
    const value = input[key].trim();
    return value && value.length <= maxLength ? value : null;
  };

  const appName = stringField("appName", 40);
  const tagline = stringField("tagline", 80);
  const description = stringField("description", 240);
  const welcomeMessage = stringField("welcomeMessage", 240);
  const logoUrl = stringField("logoUrl", 180);

  if (!appName || !tagline || !description || !welcomeMessage || !logoUrl) {
    return { error: "Please complete every text field within its character limit." };
  }
  const allowedLogoCharacters = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/_.-";
  if (!logoUrl.startsWith("/") || logoUrl.startsWith("//") || logoUrl.includes("..") ||
      logoUrl.startsWith("/api/") || [...logoUrl].some(character => !allowedLogoCharacters.includes(character))) {
    return { error: "Logo URL must be a safe file path on this website, such as /infosec-logo.svg." };
  }

  const colors = ["primaryColor", "pageBg", "headerBg", "aiBubbleColor"];
  for (const key of colors) {
    if (!validHexColor(input[key])) return { error: "Choose valid colors for every color field." };
  }

  return {
    settings: {
      appName,
      tagline,
      description,
      welcomeMessage,
      logoUrl,
      primaryColor: input.primaryColor.toLowerCase(),
      pageBg: input.pageBg.toLowerCase(),
      headerBg: input.headerBg.toLowerCase(),
      aiBubbleColor: input.aiBubbleColor.toLowerCase()
    }
  };
}

async function handlePublicSettings(env) {
  return json(await readSiteSettings(env));
}

async function handleManifest(env) {
  const settings = await readSiteSettings(env);
  const manifest = {
    name: settings.appName + " - " + settings.tagline,
    short_name: settings.appName.slice(0, 16),
    description: settings.description,
    id: "/",
    start_url: "/",
    scope: "/",
    display: "standalone",
    orientation: "any",
    background_color: settings.pageBg,
    theme_color: settings.primaryColor,
    lang: "hi",
    icons: [
      { src: "/infosec-icon.svg", sizes: "any", type: "image/svg+xml", purpose: "any" }
    ],
    shortcuts: [
      { name: "New AI Chat", short_name: "Chat", url: "/?mode=chat", icons: [{ src: "/infosec-icon.svg", sizes: "any", type: "image/svg+xml" }] },
      { name: "Generate Image", short_name: "Image", url: "/?mode=image", icons: [{ src: "/infosec-icon.svg", sizes: "any", type: "image/svg+xml" }] }
    ]
  };
  return new Response(JSON.stringify(manifest), {
    headers: {
      "Content-Type": "application/manifest+json; charset=UTF-8",
      "Cache-Control": "no-store"
    }
  });
}

async function handleAdminLogin(request, env) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!sameOriginRequest(request)) return json({ error: "Request origin is not allowed." }, 403);
  if (!env.SITE_SETTINGS) {
    return json({ error: "Admin storage is not configured yet. Add the SITE_SETTINGS KV binding in Cloudflare and deploy." }, 503);
  }
  if (!env.ADMIN_PASSWORD || env.ADMIN_PASSWORD.length < 16) {
    return json({ error: "Admin password is not configured. Add an ADMIN_PASSWORD secret (at least 16 characters) in Cloudflare." }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }
  const password = typeof body?.password === "string" ? body.password : "";
  const ipAddress = request.headers.get("CF-Connecting-IP") || "unknown";
  const ipDigest = await crypto.subtle.digest("SHA-256", encoder.encode(ipAddress));
  const attemptKey = "admin-login-fail:" + b64url(new Uint8Array(ipDigest));
  const attempts = Number(await env.SITE_SETTINGS.get(attemptKey)) || 0;
  if (attempts >= 5) {
    return json({ error: "Too many login attempts. Try again in about 10 minutes." }, 429);
  }

  if (!password || password.length > 256 || !(await passwordMatches(password, env.ADMIN_PASSWORD))) {
    await env.SITE_SETTINGS.put(attemptKey, String(attempts + 1), { expirationTtl: 600 });
    return json({ error: "Password is incorrect." }, 401);
  }
  await env.SITE_SETTINGS.delete(attemptKey);

  const session = await createAdminSession(env.ADMIN_PASSWORD);
  return json(
    { success: true },
    200,
    { "Set-Cookie": ADMIN_COOKIE + "=" + session + "; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=" + ADMIN_SESSION_SECONDS }
  );
}

async function handleAdminLogout(request) {
  if (request.method !== "POST") return json({ error: "Method not allowed." }, 405);
  if (!sameOriginRequest(request)) return json({ error: "Request origin is not allowed." }, 403);
  return json(
    { success: true },
    200,
    { "Set-Cookie": ADMIN_COOKIE + "=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0" }
  );
}

async function handleAdminSettings(request, env) {
  if (!env.SITE_SETTINGS) return json({ error: "Admin storage is not configured yet." }, 503);
  if (!env.ADMIN_PASSWORD || !(await hasAdminSession(request, env.ADMIN_PASSWORD))) {
    return json({ error: "Please log in again." }, 401);
  }

  if (request.method === "GET") {
    return json(await readSiteSettings(env));
  }
  if (request.method !== "PUT") return json({ error: "Method not allowed." }, 405);
  if (!sameOriginRequest(request)) return json({ error: "Request origin is not allowed." }, 403);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const checked = validateSiteSettings(body);
  if (checked.error) return json({ error: checked.error }, 400);

  try {
    await env.SITE_SETTINGS.put("public-settings", JSON.stringify(checked.settings));
    return json({ success: true, settings: checked.settings });
  } catch (error) {
    console.error("Could not save site settings:", error?.name || "Error");
    return json({ error: "Settings could not be saved. Check the Cloudflare KV binding." }, 503);
  }
}

function validateMessages(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return { error: "Invalid request body" };
  }

  let messages;

  if (Array.isArray(body.messages)) {
    if (body.messages.length === 0 || body.messages.length > 20) {
      return { error: "Send between 1 and 20 messages" };
    }
    messages = body.messages;
  } else if (typeof body.message === "string" && body.message.trim()) {
    messages = [{ role: "user", content: body.message }];
  } else {
    return { error: "Message is required" };
  }

  const cleaned = [];
  let totalLength = 0;
  let imageCount = 0;

  for (const item of messages) {
    if (!item || !["user", "assistant"].includes(item.role)) {
      return { error: "Invalid chat message role" };
    }

    if (typeof item.content === "string") {
      const content = item.content.trim();
      if (!content) return { error: "Message content is required" };

      const limit = item.role === "user" ? 4000 : 12000;
      if (content.length > limit) {
        return { error: "A chat message is too long" };
      }

      totalLength += content.length;
      cleaned.push({ role: item.role, content });
      continue;
    }

    if (item.role !== "user" || !Array.isArray(item.content) || item.content.length < 1 || item.content.length > 2) {
      return { error: "Invalid multimodal message" };
    }

    const parts = [];
    let textSeen = false;
    let imageSeen = false;

    for (const part of item.content) {
      if (part?.type === "text" && typeof part.text === "string" && !textSeen) {
        const text = part.text.trim();
        if (text.length > 4000) return { error: "Image question is too long" };
        if (text) {
          parts.push({ type: "text", text });
          totalLength += text.length;
        }
        textSeen = true;
        continue;
      }

      if (part?.type === "image_url" && !imageSeen && part.image_url && typeof part.image_url.url === "string") {
        const imageUrl = part.image_url.url;
        const validDataUrl = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(imageUrl);
        if (!validDataUrl || imageUrl.length > 3000000) {
          return { error: "Invalid image. Upload a JPG, PNG, or WEBP image up to 2 MB after compression." };
        }

        imageSeen = true;
        imageCount += 1;
        if (imageCount > 1) return { error: "Send one image per message." };
        totalLength += imageUrl.length;
        parts.push({
          type: "image_url",
          image_url: { url: imageUrl }
        });
        continue;
      }

      return { error: "Unsupported image message format" };
    }

    if (!imageSeen || parts.length === 0) {
      return { error: "Image content is missing" };
    }

    cleaned.push({ role: "user", content: parts });
  }

  if (totalLength > 3200000) {
    return { error: "Chat request is too large. Try a smaller image." };
  }

  return { messages: cleaned };
}

async function handleChat(request, env) {
  if (request.method !== "POST") {
    return json({ error: "Only POST allowed" }, 405);
  }

  if (!env.OPENROUTER_API_KEY) {
    return json({ error: "API key not configured" }, 500);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON" }, 400);
  }

  const checked = validateMessages(body);
  if (checked.error) {
    return json({ error: checked.error }, 400);
  }

  let providerResponse;
  try {
    providerResponse = await fetch(
      "https://openrouter.ai/api/v1/chat/completions",
      {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${env.OPENROUTER_API_KEY}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          // Let OpenRouter choose an available free model dynamically.
          // The free router only selects free models; it does not fall back to paid models.
          model: "openrouter/free",
          temperature: 0.3,
          messages: [
            {
              role: "system",
              content: [
                "You are InfoSec AI, a careful, capable, friendly assistant.",
                "LANGUAGE: Reply in the same language and script as the user's latest message. Understand Hindi, Hinglish, and English. Do not switch languages unnecessarily.",
                "ACCURACY: Accuracy is more important than sounding confident. Never invent facts, dates, names, statistics, quotes, sources, or actions. If you are unsure, say exactly what is uncertain and what would be needed to verify it.",
                "CURRENT FACTS: Do not pretend to browse the web or know live information. If a question requires current information and no live-search tool is available, say that you cannot verify it live.",
                "RELEVANCE: Answer the exact question first. Avoid generic introductions, repeated conclusions, and unrelated suggestions. Ask one short clarification only when it is truly necessary; otherwise state a reasonable assumption.",
                "REASONING: Carefully check calculations, comparisons, and assumptions before answering. For math, show the key steps briefly. For coding, provide complete, runnable changes, preserve the user's existing setup, and explain where code belongs.",
                "STYLE: Be natural and respectful. Use clear, simple language. Keep ordinary answers concise; provide detail when asked. Do not claim to be ChatGPT or another model.",
                "LIMITS: Be transparent about model limits and do not promise perfect accuracy. Keep responses safe and age-appropriate."
              ].join("\n")
            },
            ...checked.messages
          ]
        }),
        signal: AbortSignal.timeout(30000)
      }
    );
  } catch (error) {
    console.error("OpenRouter chat connection failed:", error?.name || "Error");
    return json({ error: "AI provider connection failed. Please try again." }, 502);
  }

  if (!providerResponse.ok) {
    let providerErrorMessage = "";
    try {
      const errorBody = await providerResponse.clone().json();
      providerErrorMessage = errorBody?.error?.message || errorBody?.message || "";
    } catch {
      // Do not expose raw provider response bodies to website visitors.
    }

    console.error(
      "OpenRouter chat returned HTTP",
      providerResponse.status,
      "message:",
      String(providerErrorMessage).slice(0, 300)
    );

    const retryAfter = providerResponse.headers.get("retry-after");
    const isUnavailable = providerResponse.status === 503;
    return json(
      {
        error: isUnavailable
          ? "Free AI service is temporarily busy or unavailable. Please try again shortly."
          : "AI provider error",
        status: providerResponse.status,
        retryAfter: retryAfter || null
      },
      isUnavailable ? 503 : 502,
      retryAfter ? { "Retry-After": retryAfter } : {}
    );
  }

  const contentType = providerResponse.headers.get("content-type") || "unknown";
  let providerText;

  try {
    providerText = await providerResponse.text();
  } catch {
    return json({ error: "Could not read AI provider response" }, 502);
  }

  let data;
  try {
    data = JSON.parse(providerText);
  } catch {
    console.error(
      "OpenRouter returned a non-JSON success response:",
      "HTTP", providerResponse.status,
      "content-type", contentType,
      "body-length", providerText.length
    );
    return json({
      error: "OpenRouter returned a non-JSON response. Please retry; if it continues, check the OpenRouter activity log.",
      providerStatus: providerResponse.status,
      providerContentType: contentType
    }, 502);
  }

  const reply = data?.choices?.[0]?.message?.content;
  if (typeof reply !== "string" || !reply.trim()) {
    return json({ error: "No AI response received" }, 502);
  }

  return json({ reply: reply.trim() });
}

async function handleImageEdit(request, env) {
  if (request.method !== "POST") return json({ error: "Only POST allowed" }, 405);
  if (!env.AI) return json({ error: "Workers AI binding is missing." }, 503);

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON." }, 400);
  }

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  const imageData = typeof body?.image === "string" ? body.image : "";
  if (!prompt) return json({ error: "बताइए कि तस्वीर में क्या बदलाव करना है।" }, 400);
  if (prompt.length > 1200) return json({ error: "Edit instruction बहुत लंबा है।" }, 400);

  const imageMatch = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/i.exec(imageData);
  if (!imageMatch || imageData.length > 900000) {
    return json({ error: "Reference image सही format में नहीं है या बहुत बड़ी है।" }, 400);
  }

  try {
    const binary = atob(imageMatch[2]);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

    const width = Number.isInteger(body.width) && body.width >= 256 && body.width <= 1920
      ? body.width
      : 1024;
    const height = Number.isInteger(body.height) && body.height >= 256 && body.height <= 1920
      ? body.height
      : 1024;

    const asksForPersonChange =
      /\\b(student|person|boy|girl|man|woman|child|teen|teacher|face)\\b/i.test(prompt) ||
      /(स्टूडेंट|छात्र|विद्यार्थी|लड़का|लड़की|व्यक्ति|चेहरा|टीचर)/i.test(prompt);

    const editInstructions = [
      "IMAGE 0 IS THE ORIGINAL IMAGE. This is an image edit, not a request to create a different scene from scratch.",
      "PRIMARY EDIT — perform this exact requested change clearly and visibly: " + prompt,
      "Do not skip, ignore, or replace the requested change with an unrelated visual effect.",
      asksForPersonChange
        ? "The requested target is a person/student. Actually change or replace that person so the result visibly shows a different person as requested, while keeping the person in the same place and approximate scale unless the user asks otherwise."
        : "Change only the specific subject or area named in the primary edit.",
      "LOCK THE REST OF IMAGE 0: preserve the room, walls, wall shade and texture, window, curtains, study table, chair, books, objects, background, lighting, shadows, camera angle, framing, perspective, color palette, and art style.",
      "Do not add smoke, fog, mist, haze, vapor, dust, particles, glow, lens effects, filters, or decorative effects unless the user explicitly asks for them.",
      "Do not change, repaint, recolor, relight, blur, crop, zoom, move, add, or remove any unmentioned object or background detail.",
      "Keep the original composition and aspect ratio. Only the requested target should visibly change."
    ].join("\\n");

    const form = new FormData();
    form.append("prompt", editInstructions);
    form.append("input_image_0", new Blob([bytes], { type: "image/" + imageMatch[1].toLowerCase() }), "reference." + imageMatch[1].toLowerCase());
    form.append("width", String(width));
    form.append("height", String(height));
    form.append("guidance", "5");

    const multipart = new Response(form);
    const result = await env.AI.run("@cf/black-forest-labs/flux-2-klein-4b", {
      multipart: {
        body: multipart.body,
        contentType: multipart.headers.get("content-type")
      }
    });

    if (!result || typeof result.image !== "string" || !result.image) {
      return json({ error: "Image edit model ने कोई नई तस्वीर नहीं लौटाई।" }, 502);
    }
    return json({ image: "data:image/jpeg;base64," + result.image, edited: true });
  } catch (error) {
    console.error("Workers AI image edit failed:", error?.name || "Error");
    return json({ error: "तस्वीर edit नहीं हो पाई। Model या daily AI allowance उपलब्ध न होने पर बाद में कोशिश करें।" }, 503);
  }
}

async function handleImage(request, env) {
  if (request.method !== "POST") {
    return json({ error: "Only POST allowed" }, 405);
  }

  if (!env.AI) {
    return json({
      error: "Cloudflare Workers AI binding is missing. Check wrangler.jsonc and deploy again."
    }, 503);
  }

  let body;
  try {
    body = await request.json();
  } catch {
    return json({ error: "Request body must be valid JSON" }, 400);
  }

  const prompt = typeof body?.prompt === "string" ? body.prompt.trim() : "";
  if (!prompt) {
    return json({ error: "Please describe the image you want to make." }, 400);
  }
  if (prompt.length > 2048) {
    return json({ error: "Image prompt is too long (maximum 2048 characters)." }, 400);
  }

  const stylePrompts = {
    realistic: "Photorealistic image, natural lighting, realistic textures and details.",
    anime: "Japanese anime illustration, expressive linework, rich colors, polished anime art.",
    "3d": "High-quality 3D render, detailed materials, cinematic lighting, polished 3D illustration.",
    watercolor: "Traditional watercolor painting, soft pigment washes, visible paper texture, artistic brushwork.",
    cyberpunk: "Cyberpunk futuristic art, atmospheric neon lights, vivid blue and magenta glow, cinematic night mood.",
    pixel: "Detailed pixel art, crisp pixel clusters, retro game aesthetic, carefully limited color palette.",
    digital: "High-quality digital illustration, clean composition, detailed professional concept art."
  };

  const chosenStyle = typeof body.style === "string" && stylePrompts[body.style]
    ? body.style
    : "realistic";
  const styledPrompt = `${prompt}\n\nArt direction: ${stylePrompts[chosenStyle]}`;

  try {
    const result = await env.AI.run(
      "@cf/black-forest-labs/flux-1-schnell",
      {
        prompt: styledPrompt,
        steps: 4
      }
    );

    if (!result || typeof result.image !== "string" || !result.image) {
      return json({ error: "The image model returned no image. Please try another prompt." }, 502);
    }

    return json({
      image: `data:image/jpeg;charset=utf-8;base64,${result.image}`,
      style: chosenStyle
    });
  } catch (error) {
    console.error("Workers AI image generation failed:", error?.name || "Error");
    return json({
      error: "Image generation is temporarily unavailable. The free daily AI allowance may be used up; try again after it resets."
    }, 503);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // Serve a minimal sitemap directly from the Worker (no static-asset dependency).
    if (url.pathname === "/sitemap.xml" && request.method === "GET") {
      const sitemap = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url>
    <loc>${url.origin}/</loc>
  </url>
</urlset>`;
      return new Response(sitemap, {
        status: 200,
        headers: {
          "Content-Type": "application/xml; charset=UTF-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }

    // Publish the matching sitemap location and allow public crawling.
    if (url.pathname === "/robots.txt" && request.method === "GET") {
      const robots = `User-agent: *
Allow: /

Sitemap: ${url.origin}/sitemap.xml
`;
      return new Response(robots, {
        status: 200,
        headers: {
          "Content-Type": "text/plain; charset=UTF-8",
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff"
        }
      });
    }

    if (url.pathname === "/api/chat") {
      return handleChat(request, env);
    }

    if (url.pathname === "/api/image") {
      return handleImage(request, env);
    }

    if (url.pathname === "/api/image-edit") {
      return handleImageEdit(request, env);
    }

    if (url.pathname === "/api/site-settings" && request.method === "GET") {
      return handlePublicSettings(env);
    }

    if (url.pathname === "/manifest.webmanifest" && request.method === "GET") {
      return handleManifest(env);
    }

    if (url.pathname === "/api/admin/login") {
      return handleAdminLogin(request, env);
    }

    if (url.pathname === "/api/admin/logout") {
      return handleAdminLogout(request);
    }

    if (url.pathname === "/api/admin/settings") {
      return handleAdminSettings(request, env);
    }

    if (url.pathname.startsWith("/api/")) {
      return json({ error: "API route not found" }, 404);
    }

    return env.ASSETS.fetch(request);
  }
};
