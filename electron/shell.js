const desktop = window.olantisDesktop;
const search = new URLSearchParams(window.location.search);
const iconPath = search.get("icon");
// The title bar layout differs per platform (shell.css): macOS keeps its native
// traffic lights, so its custom window controls are hidden.
const platform = search.get("platform");
if (platform) document.documentElement.dataset.platform = platform;

if (iconPath) {
  for (const id of ["brand-icon", "splash-icon"]) {
    const icon = document.getElementById(id);
    if (icon) icon.src = iconPath;
  }
}

const backButton = document.getElementById("back-button");
const forwardButton = document.getElementById("forward-button");
const homeButton = document.getElementById("home-button");

backButton.addEventListener("click", () => desktop.goBack());
forwardButton.addEventListener("click", () => desktop.goForward());
// The brand is the desktop home control: the overview dashboard for a signed-in
// session, the landing page otherwise. The main process resolves which.
homeButton.addEventListener("click", () => desktop.goHome());

function updateNavButtons({ canGoBack, canGoForward }) {
  backButton.disabled = !canGoBack;
  forwardButton.disabled = !canGoForward;
}

desktop.navState().then(updateNavButtons);
desktop.onNavStateChange(updateNavButtons);

// The splash sits in this page, under the app view, so it must not stay in the
// DOM once the page is showing: Electron's draggable-region handling works at
// the window level, and a leftover full-window element is exactly what made
// every click in the app do nothing. Check the current state as well as listen,
// since the view can be revealed before this page has loaded.
function dismissSplash() {
  document.getElementById("splash")?.remove();
}

desktop.onAppReady(dismissSplash);
desktop.isAppReady().then((ready) => {
  if (ready) dismissSplash();
});

document.getElementById("minimize-button").addEventListener("click", () => desktop.minimize());
document
  .getElementById("maximize-button")
  .addEventListener("click", () => desktop.toggleMaximize());
document.getElementById("close-button").addEventListener("click", () => desktop.close());

const maximizeButton = document.getElementById("maximize-button");
const maximizeIcon = maximizeButton.querySelector("svg");

function updateMaximizeButton(maximized) {
  maximizeButton.setAttribute("aria-label", maximized ? "Restore" : "Maximize");
  maximizeButton.title = maximized ? "Restore" : "Maximize";
  maximizeIcon.innerHTML = maximized
    ? '<path d="M4 2.5h5.5v5.5M7 4.5H2.5V10H8V7" />'
    : '<rect x="2.25" y="2.25" width="7.5" height="7.5" rx=".5" />';
}

desktop.isMaximized().then(updateMaximizeButton);
desktop.onMaximizedChange(updateMaximizeButton);

// Recovery panel: main sends the reason when the embedded app fails past its
// retry budget or its renderer has gone, and a null message once it is healthy
// again. Reload asks main to point the view at the entry URL once more.
const errorPanel = document.getElementById("app-error");
const errorPanelMessage = document.getElementById("app-error-message");

function showAppError({ message }) {
  errorPanel.hidden = !message;
  if (message) errorPanelMessage.textContent = message;
}

desktop.onAppError(showAppError);
document.getElementById("app-error-reload").addEventListener("click", () => desktop.reloadApp());
