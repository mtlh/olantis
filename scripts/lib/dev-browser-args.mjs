function requireValue(argv, index, flag) {
  const value = argv[index + 1];
  if (!value || value.startsWith("--")) throw new Error(`${flag} needs a value.`);
  return value;
}

function parseSize(value) {
  const match = /^(\d+)x(\d+)$/i.exec(value);
  if (!match) throw new Error(`Invalid size "${value}"; expected WIDTHxHEIGHT, e.g. 1440x900.`);
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parseCdpValue(argv, index, flag) {
  const next = argv[index + 1];
  if (next && !next.startsWith("--")) return { value: next, consumed: 1 };
  if (flag === "--remote-debugging-port") throw new Error(`${flag} needs a value.`);
  return { value: "9222", consumed: 0 };
}

/**
 * Parse the dev-browser CLI. Actions keep the order they appear on the command
 * line so one invocation can navigate, wait, fill, click and capture in a
 * scripted sequence without a separate config file.
 */
export function parseBrowserArgs(argv, env = process.env) {
  const options = {
    baseUrl: env.OLANTIS_DEV_URL || env.OLANTIS_BASE_URL || "http://localhost:3000",
    url: null,
    demo: false,
    refreshDemo: false,
    cdp: null,
    target: null,
    width: 1440,
    height: 900,
    timeoutMs: 15_000,
    profile: null,
    freshProfile: false,
    fullPage: false,
    sizeExplicit: false,
    cookies: [],
    actions: [],
    help: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    const [flag, inlineValue] =
      arg.startsWith("--") && arg.includes("=")
        ? [arg.slice(0, arg.indexOf("=")), arg.slice(arg.indexOf("=") + 1)]
        : [arg, null];
    const value = () => {
      if (inlineValue !== null) return inlineValue;
      const next = requireValue(argv, index, flag);
      index += 1;
      return next;
    };
    switch (flag) {
      case "--help":
      case "-h":
        options.help = true;
        break;
      case "--url":
        options.url = value();
        break;
      case "--base-url":
        options.baseUrl = value();
        break;
      case "--demo":
        options.demo = true;
        break;
      case "--refresh-demo":
        options.refreshDemo = true;
        break;
      case "--cdp":
      case "--remote-debugging-port": {
        if (inlineValue !== null) {
          options.cdp = inlineValue;
        } else {
          const parsed = parseCdpValue(argv, index, flag);
          options.cdp = parsed.value;
          index += parsed.consumed;
        }
        break;
      }
      case "--target":
        options.target = value();
        break;
      case "--size": {
        const size = parseSize(value());
        options.width = size.width;
        options.height = size.height;
        options.sizeExplicit = true;
        break;
      }
      case "--width":
        options.width = Number(value());
        options.sizeExplicit = true;
        break;
      case "--height":
        options.height = Number(value());
        options.sizeExplicit = true;
        break;
      case "--timeout":
        options.timeoutMs = Number(value());
        break;
      case "--profile":
        options.profile = value();
        break;
      case "--fresh-profile":
        options.freshProfile = true;
        break;
      case "--full-page":
        options.fullPage = true;
        break;
      case "--cookie": {
        const raw = value();
        const separator = raw.indexOf("=");
        if (separator <= 0) throw new Error(`Invalid --cookie "${raw}"; expected name=value.`);
        options.cookies.push({ name: raw.slice(0, separator), value: raw.slice(separator + 1) });
        break;
      }
      case "--wait-for":
        options.actions.push({ type: "waitFor", selector: value() });
        break;
      case "--wait-text":
        options.actions.push({ type: "waitText", text: value() });
        break;
      case "--click":
        options.actions.push({ type: "click", selector: value() });
        break;
      case "--fill": {
        const selector = value();
        const fillValue = value();
        options.actions.push({ type: "fill", selector, value: fillValue });
        break;
      }
      case "--eval":
        options.actions.push({ type: "eval", expression: value() });
        break;
      case "--screenshot":
        options.actions.push({ type: "screenshot", file: value() });
        break;
      case "--sleep":
        options.actions.push({ type: "sleep", ms: Number(value()) });
        break;
      default:
        throw new Error(`Unknown option "${arg}". Run with --help for usage.`);
    }
  }
  if (
    !Number.isFinite(options.width) ||
    options.width < 1 ||
    !Number.isFinite(options.height) ||
    options.height < 1
  ) {
    throw new Error("Width and height must be positive numbers.");
  }
  if (!Number.isFinite(options.timeoutMs) || options.timeoutMs < 1)
    throw new Error("Timeout must be a positive number of milliseconds.");
  return options;
}

export const BROWSER_USAGE = `Usage: node scripts/dev-browser.mjs [options] [actions in order]

Options:
  --url <path|url>        Page to open (default "/" for web, or /dashboard with --demo)
  --base-url <url>        Origin of the app (default http://localhost:3000)
  --demo                  Sign in with the cached signed demo cookie
  --refresh-demo          Mint a fresh demo session instead of using the cache
  --cdp [port]            Attach to a running Electron/Chrome instead of launching one (default 9222)
  --target <substring>    Pick the CDP page target whose URL contains this string
  --size <WxH>            Viewport (default 1440x900)
  --profile <dir>         Browser profile directory (default .dev/browser-profile)
  --fresh-profile         Wipe the profile before launching
  --full-page             Capture full-page screenshots
  --cookie <name=value>   Set an extra cookie for the page origin
  --timeout <ms>          Wait timeout (default 15000)

Actions (run in the order given):
  --wait-for <selector>   Wait until a selector matches
  --wait-text <text>      Wait until the body contains text
  --click <selector>      Scroll into view and click
  --fill <selector> <text> Set a React-controlled input/textarea value
  --eval <expression>     Evaluate JavaScript in the page and print it as JSON
  --screenshot <file>     Save a PNG (parent directories are created)
  --sleep <ms>            Pause between actions
`;
