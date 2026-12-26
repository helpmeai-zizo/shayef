// Four everyday screens, the way UI Automation reports them: a name, a role,
// a place, and for anything that toggles, its state. The tasks are the ones
// people actually ask for, not the ones that happen to be easy.
const { randomBytes } = require("node:crypto");

// A control the way the Windows helper sends it, before the app rounds it to
// the 0-1000 grid: a token id, pixel bounds inside the window.
function control(name, role, x, y, width = 120, height = 32, state) {
  return {
    id: randomBytes(32).toString("hex"),
    name,
    role,
    x,
    y,
    width,
    height,
    ...(state === undefined ? {} : { state }),
  };
}

// The same conversion controlMap() does, so a fixture is the shape the cascade
// really receives: 0-1000 places, a target holding the native control.
function screen(app, controls, bounds = { width: 1600, height: 900 }) {
  const items = controls.map((item) => {
    const left = (item.x * 1000) / bounds.width;
    const top = (item.y * 1000) / bounds.height;
    const w = (item.width * 1000) / bounds.width;
    const h = (item.height * 1000) / bounds.height;
    return {
      name: item.name,
      role: item.role,
      left,
      top,
      w,
      h,
      x: Math.round(left + w / 2),
      y: Math.round(top + h / 2),
      target: { window: "a".repeat(64), control: item },
    };
  });
  return { app, items, truncated: false };
}

const chrome = screen("Chrome", [
  control("Back", "button", 40, 80),
  control("Forward", "button", 90, 80),
  control("Reload", "button", 140, 80),
  control("Address and search bar", "edit", 400, 80, 700, 34),
  control("Bookmark this tab", "button", 1150, 80),
  control("Sign in", "button", 1480, 80),
  control("New tab", "tab", 260, 30, 180, 30),
  control("Flights to Cairo", "tab", 440, 30, 200, 30),
  control("Sign in", "link", 700, 400),
  control("Cheap flights to Cairo", "link", 700, 460),
  control("Book now", "button", 700, 520),
  control("Search", "edit", 300, 640, 500, 34),
  control("Search", "button", 830, 640),
]);

const explorer = screen("File Explorer", [
  control("Desktop", "treeitem", 120, 140),
  control("Downloads", "treeitem", 120, 190),
  control("Documents", "treeitem", 120, 240),
  control("Pictures", "treeitem", 120, 290),
  control("New", "button", 700, 90),
  control("Sort", "button", 800, 90),
  control("View", "button", 880, 90),
  control("report.docx", "listitem", 700, 200),
  control("holiday.jpg", "listitem", 700, 260),
  control("Search documents", "edit", 1200, 90, 300, 32),
]);

const settings = screen("Settings", [
  control("System", "listitem", 200, 150),
  control("Bluetooth & devices", "listitem", 200, 200),
  control("Network & internet", "listitem", 200, 250),
  control("Personalisation", "listitem", 200, 300),
  control("Windows Update", "listitem", 200, 350),
  control("Bluetooth", "switch", 900, 200, 60, 30, false),
  control("Night light", "switch", 900, 300, 60, 30, true),
  control("Airplane mode", "switch", 900, 350, 60, 30, false),
  control("Back", "button", 60, 90),
]);

const dialog = screen("Save changes", [
  control("Save", "button", 600, 500),
  control("Don't save", "button", 740, 500),
  control("Cancel", "button", 880, 500),
  control("File name", "edit", 500, 400, 500, 32),
  control("Save as", "button", 1020, 500),
  control("Delete", "button", 1160, 500),
]);

// Every task: what was asked, the screen it was asked on, the steps that are
// right, and whether the element tree can answer it at all.
const tasks = [
  {
    name: "browser: new tab",
    app: "Chrome",
    task: "open a new tab",
    screen: chrome,
    steps: [{ action: "press", text: "primary+t" }],
    tree: true,
  },
  {
    name: "browser: press a named button",
    app: "Chrome",
    task: "click Book now",
    screen: chrome,
    steps: [{ action: "click", text: "Book now" }],
    tree: true,
  },
  {
    name: "browser: type in a named box",
    app: "Chrome",
    task: 'type "cheap flights to cairo" in the Address and search bar',
    screen: chrome,
    steps: [
      { action: "click", text: "Address and search bar" },
      { action: "type", text: "cheap flights to cairo" },
    ],
    tree: true,
  },
  {
    name: "browser: go back",
    app: "Chrome",
    task: "go back",
    screen: chrome,
    steps: [{ action: "press", text: "alt+left" }],
    tree: true,
  },
  {
    name: "browser: something only a picture shows",
    app: "Chrome",
    task: "click the picture of the truck",
    screen: chrome,
    steps: [{ action: "click", text: "the picture of the truck" }],
    tree: false,
    look: true,
  },
  {
    name: "browser: two controls share the name",
    app: "Chrome",
    task: "click Sign in",
    screen: chrome,
    steps: [{ action: "click", text: "Sign in" }],
    tree: false,
  },
  {
    name: "explorer: a folder in the sidebar",
    app: "File Explorer",
    task: "click Documents",
    screen: explorer,
    steps: [{ action: "click", text: "Documents" }],
    tree: true,
  },
  {
    name: "explorer: a toolbar button",
    app: "File Explorer",
    task: "click the New button",
    screen: explorer,
    steps: [{ action: "click", text: "New" }],
    tree: true,
  },
  {
    name: "settings: switch something on",
    app: "Settings",
    task: "turn on Bluetooth",
    screen: settings,
    steps: [{ action: "click", text: "Bluetooth" }],
    tree: true,
  },
  {
    name: "settings: a switch already on",
    app: "Settings",
    task: "turn on Night light",
    screen: settings,
    steps: [],
    tree: true,
  },
  {
    name: "settings: a page in the sidebar",
    app: "Settings",
    task: "click Windows Update",
    screen: settings,
    steps: [{ action: "click", text: "Windows Update" }],
    tree: true,
  },
  {
    name: "dialog: the plain button",
    app: "Save changes",
    task: "click Save",
    screen: dialog,
    steps: [{ action: "click", text: "Save" }],
    tree: true,
  },
  {
    name: "dialog: a word that cannot be undone",
    app: "Save changes",
    task: "click Don't save",
    screen: dialog,
    steps: [{ action: "click", text: "Don't save" }],
    tree: true,
    confirm: true,
  },
  {
    name: "anywhere: an app by name",
    app: "Chrome",
    task: "open Notepad",
    screen: chrome,
    steps: [{ action: "open", text: "notepad" }],
    tree: true,
  },
  {
    name: "anywhere: scrolling",
    app: "Chrome",
    task: "scroll down",
    screen: chrome,
    steps: [{ action: "scroll", dy: 600 }],
    tree: true,
  },
  {
    name: "dialog: the longer of two similar names",
    app: "Save changes",
    task: "click Save as",
    screen: dialog,
    steps: [{ action: "click", text: "Save as" }],
    tree: true,
  },
  {
    name: "dialog: the same in Arabic",
    app: "Save changes",
    task: "دوس حفظ",
    screen: dialog,
    steps: [{ action: "click", text: "Save" }],
    tree: true,
  },
  {
    name: "dialog: delete",
    app: "Save changes",
    task: "click Delete",
    screen: dialog,
    steps: [{ action: "click", text: "Delete" }],
    tree: true,
    confirm: true,
  },
  {
    name: "browser: a question, not a step",
    app: "Chrome",
    task: "what does this page say about the price?",
    screen: chrome,
    steps: [],
    tree: false,
    answer: true,
  },
];

module.exports = { chrome, dialog, explorer, settings, tasks };
