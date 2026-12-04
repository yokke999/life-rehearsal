// 「人生彩排」本地服务
// 纯 Node 内置模块，无需 npm install。
// 职责：托管 public/ 静态文件 + 把 /api/chat 转发到 DeepSeek（解决浏览器跨域、不落盘密钥）。
"use strict";

const http = require("http");
const fs = require("fs");
const path = require("path");
const { URL } = require("url");

const PORT = Number(process.env.PORT) || 8787;
const HOST = "127.0.0.1";
const PUBLIC_DIR = path.join(__dirname, "public");
const DEEPSEEK_URL = "https://api.deepseek.com/chat/completions";
const MAX_BODY = 16 * 1024 * 1024; // 16MB

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".txt": "text/plain; charset=utf-8",
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type",
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on("data", (c) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error("请求体过大"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function serveStatic(req, res) {
  const url = new URL(req.url, `http://${HOST}:${PORT}`);
  let pathname = decodeURIComponent(url.pathname);
  if (pathname === "/") pathname = "/index.html";

  const safePath = path.normalize(pathname).replace(/^(\.\.[/\\])+/, "");
  let filePath = path.join(PUBLIC_DIR, safePath);
  if (!filePath.startsWith(PUBLIC_DIR)) {
    return sendJson(res, 403, { ok: false, error: "禁止访问" });
  }

  fs.readFile(filePath, (err, data) => {
    if (err) {
      if (err.code === "ENOENT") return sendJson(res, 404, { ok: false, error: "未找到 " + pathname });
      return sendJson(res, 500, { ok: false, error: "读取文件失败" });
    }
    const ext = path.extname(filePath).toLowerCase();
    res.writeHead(200, { "Content-Type": MIME[ext] || "application/octet-stream", "Cache-Control": "no-cache" });
    res.end(data);
  });
}

// 转发到 DeepSeek。请求体：{ apiKey, model, messages, temperature }
async function proxyChat(req, res) {
  let body;
  try {
    body = JSON.parse((await readBody(req)).toString("utf-8"));
  } catch (e) {
    return sendJson(res, 400, { ok: false, error: "请求体不是合法 JSON" });
  }

  const { apiKey, model, messages, temperature } = body || {};
  if (!apiKey) return sendJson(res, 400, { ok: false, error: "缺少 API Key（请在页面右上角设置里填写）" });
  if (!Array.isArray(messages) || messages.length === 0) {
    return sendJson(res, 400, { ok: false, error: "缺少对话内容" });
  }

  const payload = {
    model: model || "deepseek-chat",
    messages,
    temperature: typeof temperature === "number" ? temperature : 0.8,
    stream: false,
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120000);

  try {
    const upstream = await fetch(DEEPSEEK_URL, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + apiKey,
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    const text = await upstream.text();
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }

    if (!upstream.ok) {
      const msg = (data && data.error && data.error.message) || text.slice(0, 300) || ("HTTP " + upstream.status);
      return sendJson(res, upstream.status, { ok: false, error: "DeepSeek 返回错误：" + msg });
    }

    const content = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
    if (typeof content !== "string") {
      return sendJson(res, 502, { ok: false, error: "DeepSeek 响应格式异常：" + text.slice(0, 300) });
    }
    return sendJson(res, 200, { ok: true, content });
  } catch (e) {
    const msg = e.name === "AbortError" ? "请求超时（120s），请重试" : ("网络错误：" + (e.message || e));
    return sendJson(res, 502, { ok: false, error: msg });
  } finally {
    clearTimeout(timer);
  }
}

const server = http.createServer((req, res) => {
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
      "Access-Control-Allow-Headers": "Content-Type",
    });
    return res.end();
  }

  const url = new URL(req.url, `http://${HOST}:${PORT}`);

  if (req.method === "GET" && url.pathname === "/api/health") {
    return sendJson(res, 200, { ok: true });
  }
  if (req.method === "POST" && url.pathname === "/api/chat") {
    return proxyChat(req, res);
  }
  if (req.method === "GET") {
    return serveStatic(req, res);
  }
  return sendJson(res, 405, { ok: false, error: "不支持的请求" });
});

server.listen(PORT, HOST, () => {
  console.log("");
  console.log("  ╔══════════════════════════════════════════╗");
  console.log("  ║       人生彩排 · 对话彩排室 已启动        ║");
  console.log("  ╚══════════════════════════════════════════╝");
  console.log("");
  console.log("  ➜  请在浏览器打开:  http://127.0.0.1:" + PORT + "/");
  console.log("  ➜  首次使用：点右上角 ⚙️ 设置，粘贴 DeepSeek API Key");
  console.log("  ➜  按 Ctrl+C 可停止服务");
  console.log("");
});
