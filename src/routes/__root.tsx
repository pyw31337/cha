import { createRootRoute, HeadContent, Scripts } from "@tanstack/react-router";
import { GameApp } from "@/game/GameApp";
import { AuthProvider } from "@/lib/auth/provider";
import { PreviewHostBridge } from "@/components/preview-host-bridge";
import appCss from "../styles.css?url";

const asset = (path: string) => `${import.meta.env.BASE_URL}${path.replace(/^\//, "")}`;

const APP_NAME = "박서준 차차차";

export const Route = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1, viewport-fit=cover" },
      { title: APP_NAME },
      { name: "theme-color", content: "#14110e" },
      { name: "description", content: "박서준 차차차. 해안도로를 달리고, 차선을 바꾸고, 점프해서 연료가 떨어지기 전까지 버텨라." },
      { property: "og:title", content: APP_NAME },
      { property: "og:description", content: "해안도로 무한 질주. 차선을 바꾸고 점프해서 달려라." },
      { property: "og:image", content: asset("/og.jpg") },
      { name: "twitter:card", content: "summary_large_image" },
      { name: "twitter:title", content: APP_NAME },
      { name: "twitter:image", content: asset("/og.jpg") },
    ],
    links: [
      { rel: "icon", type: "image/svg+xml", href: asset("/favicon.svg") },
      { rel: "icon", type: "image/png", sizes: "32x32", href: asset("/favicon-32.png") },
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: asset("/__grok/manifest.webmanifest") },
      { rel: "apple-touch-icon", href: asset("/icon-180.png") },
      {
        rel: "stylesheet",
        href: "https://fonts.googleapis.com/css2?family=Black+Han+Sans&family=IBM+Plex+Sans+KR:wght@400;600;700&display=swap",
      },
    ],
  }),
  component: () => (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <HeadContent />
      </head>
      <body>
        <PreviewHostBridge />
        <AuthProvider>
          {/* v6: single-route game — rendered directly from the root instead of <Outlet />.
              The static SPA shell has no child match, so the root Outlet renders nothing on the
              server while the hydrating client renders <Suspense> + <Match>, which trips React
              hydration error #418 (TanStack/router#8473). GameApp renders null until its mount
              effect, so the shell and the hydration pass match; the router still provides the
              head and error boundary. */}
          <GameApp />
        </AuthProvider>
        <Scripts />
      </body>
    </html>
  ),
});
