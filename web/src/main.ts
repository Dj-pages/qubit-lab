import "./styles.css";
import { EngineClient } from "./engine/engineClient";
import { BuilderScreen } from "./ui/builder";
import { RaceScreen } from "./ui/race";
import { SearchScreen } from "./ui/search";

type ScreenName = "search" | "builder" | "race";

function showBootError(message: string): void {
  const box = document.getElementById("boot-error");
  if (!box) {
    return;
  }
  box.textContent = message;
  box.hidden = false;
}

function boot(): void {
  const searchRoot = document.getElementById("screen-search");
  const builderRoot = document.getElementById("screen-builder");
  const raceRoot = document.getElementById("screen-race");
  if (!searchRoot || !builderRoot || !raceRoot) {
    showBootError("The page is missing a screen container.");
    return;
  }

  const screenFromUrl = (url: string): ScreenName => {
    let hash = "";
    try {
      hash = new URL(url).hash;
    } catch {
      hash = "";
    }
    if (hash.startsWith("#c=")) {
      return "builder";
    }
    const candidate = hash.replace(/^#/u, "");
    if (candidate === "builder" || candidate === "race" || candidate === "search") {
      return candidate;
    }
    return "search";
  };
  const initialScreen = screenFromUrl(window.location.href);

  const client = new EngineClient();
  const search = new SearchScreen(searchRoot, client);
  const builder = new BuilderScreen(builderRoot, client);
  const race = new RaceScreen(raceRoot, client);

  const roots: Record<ScreenName, HTMLElement> = {
    search: searchRoot,
    builder: builderRoot,
    race: raceRoot,
  };
  const tabs = Array.from(
    document.querySelectorAll<HTMLButtonElement>(".tab[data-screen]"),
  );
  let current: ScreenName | null = null;

  const activate = (name: ScreenName, updateHash: boolean): void => {
    if (current === name) {
      if (updateHash) {
        setHashForScreen(name);
      }
      return;
    }
    current = name;
    for (const [screenName, root] of Object.entries(roots) as Array<
      [ScreenName, HTMLElement]
    >) {
      const active = screenName === name;
      root.hidden = !active;
      root.classList.toggle("active", active);
    }
    for (const tab of tabs) {
      const active = tab.dataset.screen === name;
      tab.classList.toggle("active", active);
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
    }
    search.setActive(name === "search");
    race.setActive(name === "race");
    if (updateHash) {
      setHashForScreen(name);
    }
  };

  const setHashForScreen = (name: ScreenName): void => {
    const next = `#${name}`;
    if (window.location.hash !== next) {
      window.history.replaceState(null, "", next);
    }
  };

  for (const tab of tabs) {
    tab.addEventListener("click", () => {
      const name = tab.dataset.screen as ScreenName | undefined;
      if (name) {
        activate(name, true);
      }
    });
  }

  window.addEventListener("hashchange", (event) => {
    activate(screenFromUrl(event.newURL), false);
  });

  document.querySelector<HTMLAnchorElement>(".brand")?.addEventListener("click", (event) => {
    event.preventDefault();
    activate("search", true);
  });

  activate(initialScreen, false);

  window.addEventListener("pagehide", () => client.dispose(), { once: true });
}

window.addEventListener("error", (event) => {
  showBootError(`Startup error: ${event.message}`);
});

try {
  boot();
} catch (error) {
  showBootError(
    `Could not start Qubit Lab: ${
      error instanceof Error ? error.message : String(error)
    }`,
  );
}
