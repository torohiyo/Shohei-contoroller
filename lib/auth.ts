import { NextAuthOptions } from "next-auth";
import GoogleProvider from "next-auth/providers/google";
import { kv as redis } from "@/lib/kv";

const PRODUCTION_URL = "https://shohei-contoroller.vercel.app";

export const authOptions: NextAuthOptions = {
  providers: [
    GoogleProvider({
      clientId: process.env.GOOGLE_CLIENT_ID!,
      clientSecret: process.env.GOOGLE_CLIENT_SECRET!,
      authorization: {
        params: {
          scope: "openid email profile https://www.googleapis.com/auth/calendar https://www.googleapis.com/auth/gmail.modify",
          access_type: "offline",
          prompt: "consent",
          redirect_uri: `${PRODUCTION_URL}/api/auth/callback/google`,
        },
      },
    }),
  ],
  callbacks: {
    async jwt({ token, account }) {
      // 初回ログイン時
      if (account) {
        token.accessToken = account.access_token;
        token.refreshToken = account.refresh_token;
        token.expiresAt = (account.expires_at ?? 0) * 1000; // ms に変換
        if (account.refresh_token) {
          await redis.set("push:refresh_token", account.refresh_token).catch(() => {});
        }
        return token;
      }

      // トークンがまだ有効（60秒バッファ）— 旧セッションは秒、新セッションはmsで保存
      const expiry = (token.expiresAt as number) < 4102444800
        ? (token.expiresAt as number) * 1000
        : (token.expiresAt as number);
      if (Date.now() < expiry - 60000) return token;

      // アクセストークンをリフレッシュ
      try {
        const res = await fetch("https://oauth2.googleapis.com/token", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: new URLSearchParams({
            client_id: process.env.GOOGLE_CLIENT_ID!,
            client_secret: process.env.GOOGLE_CLIENT_SECRET!,
            grant_type: "refresh_token",
            refresh_token: token.refreshToken as string,
          }),
        });
        const refreshed = await res.json();
        if (!res.ok) throw refreshed;
        token.accessToken = refreshed.access_token;
        token.expiresAt = Date.now() + refreshed.expires_in * 1000;
        if (refreshed.refresh_token) {
          token.refreshToken = refreshed.refresh_token;
          await redis.set("push:refresh_token", refreshed.refresh_token).catch(() => {});
        }
        return token;
      } catch (e) {
        console.error("Token refresh failed", e);
        return { ...token, error: "RefreshAccessTokenError" };
      }
    },
    async session({ session, token }) {
      session.accessToken = token.accessToken as string;
      if ((token as any).error) (session as any).error = (token as any).error;
      return session;
    },
  },
};
