import { watchForUpdates, pageIsBusy, setUnsavedWork } from "./updateCheck";

const flush = () => new Promise((r) => setTimeout(r, 0));

function setVisibility(state) {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
  document.dispatchEvent(new Event("visibilitychange"));
}

describe("watchForUpdates", () => {
  let stop;
  afterEach(() => {
    stop?.();
    stop = undefined;
    document.body.innerHTML = "";
    setUnsavedWork("test", false);
    setVisibility("visible");
  });

  function start(serverId, opts = {}) {
    const reload = jest.fn();
    const fetchServerId = jest.fn(async () => serverId);
    stop = watchForUpdates({
      loadedId: "old",
      fetchServerId,
      reload,
      ...opts,
    });
    return { reload, fetchServerId };
  }

  it("reloads when the tab comes back and a newer version is live", async () => {
    const { reload } = start("new");
    setVisibility("hidden");
    setVisibility("visible");
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("does not reload when the live version is the one loaded", async () => {
    const { reload, fetchServerId } = start("old");
    setVisibility("visible");
    await flush();
    expect(fetchServerId).toHaveBeenCalled();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does not check when the tab is hidden", async () => {
    const { fetchServerId } = start("new");
    setVisibility("hidden");
    await flush();
    expect(fetchServerId).not.toHaveBeenCalled();
  });

  it("never reloads while an editor or dialog is open, and does on a later return", async () => {
    document.body.innerHTML = '<div role="dialog"></div>';
    const { reload } = start("new");
    setVisibility("visible");
    await flush();
    expect(reload).not.toHaveBeenCalled();

    document.body.innerHTML = "";
    setVisibility("visible");
    await flush();
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it("never reloads while a song card has unsaved picks", async () => {
    setUnsavedWork("test", true);
    const { reload } = start("new");
    setVisibility("visible");
    await flush();
    expect(reload).not.toHaveBeenCalled();
  });

  it("does nothing when either version is unknown (local runs, failed check)", async () => {
    const { reload } = start("");
    setVisibility("visible");
    await flush();
    expect(reload).not.toHaveBeenCalled();

    stop();
    const failing = jest.fn();
    stop = watchForUpdates({
      loadedId: "old",
      fetchServerId: async () => {
        throw new Error("offline");
      },
      reload: failing,
    });
    setVisibility("visible");
    await flush();
    expect(failing).not.toHaveBeenCalled();
  });

  it("checks a tab left on screen once someone touches it after a long gap", async () => {
    jest.useFakeTimers({ doNotFake: ["setTimeout"] });
    try {
      const { reload, fetchServerId } = start("new", { idleAfterMs: 5000 });
      window.dispatchEvent(new Event("pointerdown")); // recent: no check
      await flush();
      expect(fetchServerId).not.toHaveBeenCalled();

      jest.advanceTimersByTime(6000);
      window.dispatchEvent(new Event("pointerdown"));
      await flush();
      expect(reload).toHaveBeenCalledTimes(1);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("pageIsBusy", () => {
  afterEach(() => {
    document.body.innerHTML = "";
  });

  it("is busy while someone is typing in a field", () => {
    document.body.innerHTML = "<input id='f' />";
    document.getElementById("f").focus();
    expect(pageIsBusy()).toBe(true);
  });

  it("is busy while a full-screen overlay is open", () => {
    document.body.innerHTML = "<div class='fixed inset-0'></div>";
    expect(pageIsBusy()).toBe(true);
  });

  it("is not busy on a plain page", () => {
    document.body.innerHTML = "<button>ok</button>";
    expect(pageIsBusy()).toBe(false);
  });
});
