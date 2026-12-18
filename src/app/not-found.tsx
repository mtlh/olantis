import Link from "next/link";
import { Logo } from "@/components/Logo";

/**
 * Any URL that is not a route. It renders inside the root layout, which ships
 * no stylesheet, so everything here is inline: nothing about this page should
 * pull a compiled Tailwind entry into every other route's bundle.
 */
export default function NotFound() {
  return (
    <main
      id="main-content"
      style={{
        display: "flex",
        minHeight: "100vh",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: "1.75rem",
        padding: "0 1.5rem",
        textAlign: "center",
        background: "#050507",
        color: "#fafafa",
        fontFamily: "var(--font-geist-sans), system-ui, sans-serif",
      }}
    >
      <Logo size={32} showText={false} />
      <div>
        <p
          style={{
            margin: 0,
            fontSize: 11,
            letterSpacing: "0.13em",
            textTransform: "uppercase",
            color: "#71717a",
          }}
        >
          404
        </p>
        <h1
          style={{
            margin: "0.75rem 0 0",
            fontSize: "1.5rem",
            fontWeight: 600,
            letterSpacing: "-0.02em",
          }}
        >
          This page could not be found.
        </h1>
      </div>
      <Link
        href="/"
        style={{
          borderRadius: 9999,
          border: "1px solid rgba(255,255,255,0.15)",
          padding: "0.625rem 1.25rem",
          fontSize: 13,
          color: "#d4d4d8",
          textDecoration: "none",
        }}
      >
        Back to Olantis
      </Link>
    </main>
  );
}
