/* The select keeps its form value and events while the picker supplies the UI. */
const selectPickers = new WeakMap();
let openSelectPicker = null;
let selectPickerCount = 0;

function refreshSelectPickers(container) {
  const selects = container instanceof HTMLSelectElement ? [container] : container.querySelectorAll("select");
  for (const select of selects) selectPickers.get(select)?.refresh();
}

function closeSelectPicker() {
  openSelectPicker?.panel.hidePopover();
}

function enhanceSelectPicker(select) {
  if (selectPickers.has(select) || select.multiple || select.size > 1) return;

  const key = select.id || `select-picker-${++selectPickerCount}`;
  const label = select.labels[0];
  const fragment = document.getElementById("selectPickerTemplate").content.cloneNode(true);
  const trigger = fragment.querySelector("button");
  const value = trigger.querySelector("span");
  const panel = fragment.querySelector(".select-picker");
  const search = panel.querySelector("input");
  const list = panel.querySelector("ul");
  const empty = panel.querySelector(".select-picker-empty");
  const error = document.createElement("small");

  trigger.id = key + "Trigger";
  value.id = key + "Value";
  panel.id = key + "Picker";
  list.id = key + "Options";
  error.id = key + "Error";
  error.className = "select-picker-error";
  error.setAttribute("role", "alert");
  error.hidden = true;
  trigger.setAttribute("popovertarget", panel.id);
  trigger.setAttribute("aria-controls", list.id);
  trigger.setAttribute("aria-describedby", [select.getAttribute("aria-describedby"), error.id].filter(Boolean).join(" "));
  search.setAttribute("aria-controls", list.id);
  if (select.closest(".mgr-field")) trigger.classList.add("mgr-picker-trigger");
  if (label) {
    if (!label.id) label.id = key + "Label";
    trigger.setAttribute("aria-labelledby", `${label.id} ${value.id}`);
    list.setAttribute("aria-labelledby", label.id);
    label.addEventListener("click", event => {
      event.preventDefault();
      trigger.focus();
    });
  }
  select.after(fragment, error);
  select.setAttribute("data-enhanced-select", "");

  let matches = [];
  let active = -1;
  const picker = { trigger, panel, position, refresh };
  selectPickers.set(select, picker);

  function refresh() {
    trigger.disabled = select.matches(":disabled");
    trigger.hidden = select.hidden;
    const text = select.selectedOptions[0]?.label || "";
    if (value.textContent !== text) value.textContent = text;
    trigger.title = text;
    trigger.toggleAttribute("data-has-value", Boolean(select.value));
    if (!label) {
      const name = select.getAttribute("aria-label") || "";
      trigger.setAttribute("aria-label", [name, text].filter(Boolean).join(", "));
      if (name) list.setAttribute("aria-label", name);
    }
    if (select.validity.valid || trigger.disabled) {
      error.hidden = true;
      trigger.removeAttribute("aria-invalid");
    }
    if (panel.matches(":popover-open")) {
      if (trigger.disabled || trigger.hidden) panel.hidePopover();
      else render();
    }
  }

  function position() {
    const viewport = window.visualViewport;
    const left = viewport?.offsetLeft ?? 0;
    const top = viewport?.offsetTop ?? 0;
    const width = viewport?.width ?? window.innerWidth;
    const bottom = top + (viewport?.height ?? window.innerHeight);
    const anchor = trigger.getBoundingClientRect();
    const panelWidth = Math.min(Math.max(anchor.width, 200), width - 16);
    panel.style.width = panelWidth + "px";
    const menuHeight = Math.min(300, panel.offsetHeight - list.clientHeight + list.scrollHeight);
    const above = Math.min(anchor.top, bottom) - top - 14;
    const below = bottom - Math.max(anchor.bottom, top) - 14;
    const opensBelow = below >= menuHeight || below >= above;
    Object.assign(panel.style, {
      left: Math.max(left + 8, Math.min(anchor.left, left + width - panelWidth - 8)) + "px",
      top: opensBelow ? Math.max(anchor.bottom + 6, top + 8) + "px" : "auto",
      bottom: opensBelow ? "auto" : window.innerHeight - Math.min(anchor.top - 6, bottom - 8) + "px",
      maxHeight: Math.min(300, Math.max(0, opensBelow ? below : above)) + "px",
    });
  }

  function highlight(index, scroll = false) {
    list.children[active]?.classList.remove("is-active");
    active = index;
    const item = list.children[active];
    for (const control of [list, search]) {
      if (item) control.setAttribute("aria-activedescendant", item.id);
      else control.removeAttribute("aria-activedescendant");
    }
    if (!item) return;
    item.classList.add("is-active");
    if (scroll) {
      const itemBounds = item.getBoundingClientRect();
      const listBounds = list.getBoundingClientRect();
      if (itemBounds.top < listBounds.top) list.scrollTop += itemBounds.top - listBounds.top;
      else if (itemBounds.bottom > listBounds.bottom) list.scrollTop += itemBounds.bottom - listBounds.bottom;
    }
  }

  function render() {
    const terms = search.value.toLocaleLowerCase().trim().split(/\s+/);
    matches = [...select.options].filter(option =>
      !option.hidden && terms.every(term => option.label.toLocaleLowerCase().includes(term)));
    list.replaceChildren(...matches.map((option, index) => {
      const item = document.createElement("li");
      item.id = `${list.id}-${index}`;
      item.textContent = option.label;
      item.dataset.index = index;
      item.setAttribute("role", "option");
      item.setAttribute("aria-selected", String(option.selected));
      if (option.matches(":disabled")) item.setAttribute("aria-disabled", "true");
      return item;
    }));
    list.scrollTop = 0;
    empty.hidden = matches.length > 0;
    const selected = matches.findIndex(option => option.selected && !option.matches(":disabled"));
    highlight(selected >= 0 ? selected : matches.findIndex(option => !option.matches(":disabled")));
  }

  function choose(index) {
    const option = matches[index];
    if (!option || !select.contains(option) || option.matches(":disabled") || select.matches(":disabled")) return;
    const changed = !option.selected;
    select.selectedIndex = option.index;
    panel.hidePopover();
    trigger.focus({ preventScroll: true });
    refresh();
    if (changed) {
      select.dispatchEvent(new Event("input", { bubbles: true }));
      select.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  function open() {
    panel.showPopover({ source: trigger });
    position();
    const focusTarget = !search.parentElement.hidden && !matchMedia("(pointer: coarse)").matches ? search : list;
    focusTarget.focus({ preventScroll: true });
    highlight(active, true);
  }

  trigger.addEventListener("click", event => {
    event.preventDefault();
    if (panel.matches(":popover-open")) panel.hidePopover();
    else open();
  });
  trigger.addEventListener("keydown", event => {
    if (!["ArrowDown", "ArrowUp"].includes(event.key)) return;
    event.preventDefault();
    if (!panel.matches(":popover-open")) open();
  });
  panel.addEventListener("beforetoggle", event => {
    const opening = event.newState === "open";
    trigger.setAttribute("aria-expanded", String(opening));
    if (!opening) {
      if (openSelectPicker === picker) openSelectPicker = null;
      return;
    }
    openSelectPicker = picker;
    search.parentElement.hidden = select.options.length <= 6 && !select.closest(".mgr-field");
    search.value = "";
    render();
  });
  panel.addEventListener("focusout", event => {
    if (event.relatedTarget && event.relatedTarget !== trigger &&
        !panel.contains(event.relatedTarget) && panel.matches(":popover-open")) panel.hidePopover();
  });
  list.addEventListener("mousedown", event => {
    if (event.target.closest("[data-index]")) event.preventDefault();
  });
  list.addEventListener("click", event => {
    const item = event.target.closest("[data-index]");
    if (item) choose(Number(item.dataset.index));
  });
  search.addEventListener("input", render);
  panel.addEventListener("keydown", event => {
    if (event.isComposing) return;
    const { key } = event;
    if (!["ArrowDown", "ArrowUp", "Enter", "Escape", "Home", "End"].includes(key)) return;
    if (event.target === search && (key === "Home" || key === "End")) return;
    event.preventDefault();
    if (key === "Escape") {
      event.stopPropagation();
      panel.hidePopover();
      trigger.focus({ preventScroll: true });
    } else if (key === "Enter") {
      choose(active);
    } else {
      const direction = key === "ArrowDown" || key === "Home" ? 1 : -1;
      const start = key === "Home" || (active < 0 && direction > 0) ? 0
        : key === "End" || active < 0 ? matches.length - 1 : active + direction;
      for (let index = start; matches[index]; index += direction) {
        if (matches[index].matches(":disabled")) continue;
        highlight(index, true);
        break;
      }
    }
  });
  select.addEventListener("change", refresh);
  select.addEventListener("invalid", event => {
    event.preventDefault();
    error.textContent = select.validationMessage;
    error.hidden = false;
    trigger.setAttribute("aria-invalid", "true");
    trigger.focus();
  });
  refresh();
}

if (typeof HTMLElement.prototype.showPopover === "function") {
  document.querySelectorAll("select").forEach(enhanceSelectPicker);
  const observer = new MutationObserver(records => {
    const selects = new Set();
    for (const record of records) {
      const element = record.target.nodeType === Node.ELEMENT_NODE ? record.target : record.target.parentElement;
      const select = element?.closest("select");
      if (select) selects.add(select);
      else for (const node of record.addedNodes) {
        if (node instanceof HTMLSelectElement) selects.add(node);
        else if (node instanceof HTMLElement) node.querySelectorAll("select").forEach(item => selects.add(item));
      }
    }
    for (const select of selects) {
      if (!select.isConnected) continue;
      enhanceSelectPicker(select);
      selectPickers.get(select)?.refresh();
    }
    if (openSelectPicker && !openSelectPicker.trigger.getClientRects().length) closeSelectPicker();
  });
  observer.observe(document.body, {
    subtree: true, childList: true, characterData: true,
    attributes: true, attributeFilter: ["aria-label", "disabled", "hidden", "label", "selected", "value"],
  });

  const positionOpenPicker = () => openSelectPicker?.position();
  window.addEventListener("resize", positionOpenPicker);
  window.addEventListener("scroll", positionOpenPicker, { capture: true, passive: true });
  window.visualViewport?.addEventListener("resize", positionOpenPicker);
  window.visualViewport?.addEventListener("scroll", positionOpenPicker);
  document.addEventListener("reset", event => queueMicrotask(() => refreshSelectPickers(event.target)));
}
