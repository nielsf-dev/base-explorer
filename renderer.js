// Use Electron's require, not Monaco's AMD one
const { ipcRenderer } = window.nodeRequire("electron");

// ----- Fake project structure -----
const files = [
  {
    id: "README.md",
    path: "README.md",
    content: "# Hello from Electron\n\nThis is a fake project."
  },
  {
    id: "src/index.ts",
    path: "src/index.ts",
    content: `export function greet(name: string): string {
  return "Hello, " + name;
}

console.log(greet("world"));
`
  },
  {
    id: "src/App.tsx",
    path: "src/App.tsx",
    content: `import React from "react";

export function App() {
  return <div>Hello from App</div>;
}
`
  }
];

let openTabs = [];      // { id, path, model, language }
let activeTabId = null;
let editor = null;
let monacoReady = false;

// ----- Window controls -----
function setupWindowControls() {
  const buttons = document.querySelectorAll(".window-button");
  buttons.forEach((btn) => {
    btn.addEventListener("click", () => {
      const action = btn.dataset.action;
      if (!action) return;
      ipcRenderer.send("window-control", action);
    });
  });
}

// ----- File tree rendering -----
function buildTreeData() {
  const tree = {};

  for (const f of files) {
    const parts = f.path.split("/");
    let current = tree;

    parts.forEach((part, idx) => {
      const isFile = idx === parts.length - 1;
      if (!current[part]) {
        current[part] = {
          type: isFile ? "file" : "folder",
          children: {}
        };
      }
      current = current[part].children;
    });
  }

  return tree;
}

function renderTreeNode(container, nodeName, nodeData, prefix = "") {
  const path = prefix ? `${prefix}/${nodeName}` : nodeName;
  const isFolder = nodeData.type === "folder";

  if (isFolder) {
    const folderEl = document.createElement("div");
    folderEl.textContent = nodeName;
    folderEl.className = "file-node folder";
    container.appendChild(folderEl);

    const childrenContainer = document.createElement("div");
    childrenContainer.style.paddingLeft = "12px";
    container.appendChild(childrenContainer);

    for (const [childName, childData] of Object.entries(nodeData.children)) {
      renderTreeNode(childrenContainer, childName, childData, path);
    }
  } else {
    const fileEl = document.createElement("div");
    fileEl.textContent = nodeName;
    fileEl.className = "file-node file";
    fileEl.dataset.path = path;
    fileEl.addEventListener("click", () => openFile(path));
    container.appendChild(fileEl);
  }
}

function renderFileTree() {
  const treeContainer = document.getElementById("file-tree");
  treeContainer.innerHTML = "";

  const treeData = buildTreeData();
  for (const [name, data] of Object.entries(treeData)) {
    renderTreeNode(treeContainer, name, data, "");
  }
}

// ----- Tabs -----
function renderTabs() {
  const tabsContainer = document.getElementById("tabs");
  tabsContainer.innerHTML = "";

  openTabs.forEach((tab) => {
    const tabEl = document.createElement("div");
    tabEl.className = "tab" + (tab.id === activeTabId ? " active" : "");
    tabEl.dataset.id = tab.id;
    tabEl.addEventListener("click", () => setActiveTab(tab.id));

    const titleEl = document.createElement("span");
    titleEl.textContent = tab.path.split("/").pop();

    const closeEl = document.createElement("span");
    closeEl.textContent = "×";
    closeEl.className = "close";
    closeEl.addEventListener("click", (e) => {
      e.stopPropagation();
      closeTab(tab.id);
    });

    tabEl.appendChild(titleEl);
    tabEl.appendChild(closeEl);
    tabsContainer.appendChild(tabEl);
  });
}

function setActiveTab(id) {
  activeTabId = id;
  renderTabs();
  updateEditorModel();
}

function closeTab(id) {
  const idx = openTabs.findIndex((t) => t.id === id);
  if (idx === -1) return;

  const [removed] = openTabs.splice(idx, 1);

  // dispose Monaco model to avoid leaks
  if (removed.model) {
    removed.model.dispose();
  }

  if (activeTabId === id) {
    activeTabId = openTabs.length ? openTabs[openTabs.length - 1].id : null;
  }

  renderTabs();
  updateEditorModel();
}

// ----- Editor / Monaco -----
function initMonaco() {
  const amdRequire = window.amdRequire;
  if (!amdRequire) {
    console.error("Monaco AMD loader (amdRequire) not found");
    return;
  }

  amdRequire.config({
    paths: {
      vs: "https://cdnjs.cloudflare.com/ajax/libs/monaco-editor/0.52.0/min/vs"
    }
  });

  amdRequire(["vs/editor/editor.main"], () => {
    const editorContainer = document.getElementById("editor-container");

    editor = monaco.editor.create(editorContainer, {
      value: "",
      language: "javascript",
      theme: "vs-dark",
      automaticLayout: true
    });

    monacoReady = true;

    // Open a default file
    openFile("README.md");
  });
}

function updateEditorModel() {
  if (!editor) return;

  const tab = openTabs.find((t) => t.id === activeTabId);
  if (!tab) {
    editor.setModel(null);
    return;
  }

  editor.setModel(tab.model);
}

function detectLanguageFromPath(path) {
  if (path.endsWith(".ts")) return "typescript";
  if (path.endsWith(".tsx")) return "typescript";
  if (path.endsWith(".js")) return "javascript";
  if (path.endsWith(".jsx")) return "javascript";
  if (path.endsWith(".md")) return "markdown";
  return "plaintext";
}

function openFile(path) {
  // If Monaco isn't ready yet, just log and bail
  if (!monacoReady || typeof monaco === "undefined" || !monaco.editor) {
    console.error("Monaco not ready yet, cannot open:", path);
    return;
  }

  const existing = openTabs.find((t) => t.path === path);
  if (existing) {
    setActiveTab(existing.id);
    highlightActiveFileNode(path);
    return;
  }

  const file = files.find((f) => f.path === path);
  if (!file) {
    console.warn("File not found:", path);
    return;
  }

  const language = detectLanguageFromPath(path);
  const model = monaco.editor.createModel(file.content, language);

  const newTab = {
    id: path,
    path,
    model,
    language
  };

  openTabs.push(newTab);
  activeTabId = newTab.id;

  renderTabs();
  updateEditorModel();
  highlightActiveFileNode(path);
}

function highlightActiveFileNode(path) {
  const nodes = document.querySelectorAll(".file-node.file");
  nodes.forEach((n) => {
    if (n.dataset.path === path) {
      n.classList.add("active");
    } else {
      n.classList.remove("active");
    }
  });
}

// ----- Bootstrap -----
window.addEventListener("DOMContentLoaded", () => {
  setupWindowControls();
  renderFileTree();
  initMonaco();
});
