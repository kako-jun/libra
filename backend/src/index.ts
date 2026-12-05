/**
 * Libra Backend API
 * 病棟ベッドサイド向けコミュニケーション補助アプリのバックエンド
 *
 * Hono on Cloudflare Workers
 *
 * Issue #67 で確定: 現在のすべての機能はバックエンドを必要とせず、
 * この scaffold は Issue #9（画面外の緊急通知のための Web Push）の
 * 実装場所としてだけ残す。それまではデプロイしない。
 * かつてあった GET /api/presets と POST /api/log は、フロントエンドが
 * 一度も呼ばない死んだコードとして #67 で削除した（定型フレーズの
 * 正本は frontend/src/lib/phrases.ts、ログはどこにも保存されていなかった）。
 */
import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./types";

const app = new Hono<{ Bindings: Env }>();

app.use("*", async (c, next) => {
  const originsStr = c.env.CORS_ORIGINS || "http://localhost:5173";
  const origins = originsStr.split(",").map((o: string) => o.trim());

  const corsMiddleware = cors({
    origin: origins,
    allowMethods: ["GET", "POST", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  });

  return corsMiddleware(c, next);
});

app.get("/", (c) => {
  return c.json({
    service: "Libra API",
    version: "0.1.0",
    status: "running",
  });
});

app.get("/health", (c) => {
  return c.json({ status: "healthy" });
});

export default app;
