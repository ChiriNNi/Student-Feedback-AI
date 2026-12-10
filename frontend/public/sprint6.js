(() => {
  "use strict";

  const adminWorkspace = $("adminOperationsWorkspace");
  const actionsWorkspace = $("actionsSection");
  const dialog = $("workflowDialog");
  const fields = $("workflowFields");
  const errorBox = $("workflowError");
  const saveButton = $("workflowSave");
  const surveyStatuses = { draft: "Draft", open: "Published", closed: "Closed" };
  const actionStatuses = { planned: "Planned", in_progress: "In progress", done: "Done" };
  const tones = { positive: "Positive", neutral: "Neutral", negative: "Negative" };
  const surveyKinds = { course: "Course evaluation", service: "Service review", survey: "General survey" };
  const defaultPrompt = "What did you like, and what should be improved?";
  const h = escapeHtml;

  let adminView = null;
  let adminData = [];
  let adminQuery = "";
  let adminRequest = 0;
  let actions = [];
  let actionFilter = "";
  let actionsRequest = 0;
  const pendingActionStatuses = new Set();
  let editorRequest = 0;
  let saveEditor = null;

  function roleIs(role) {
    return currentSession?.user?.role === role;
  }

  async function request(path, options = {}) {
    const token = currentSession?.token;
    if (!token) throw Error("Sign in to continue.");
    const { ok, data, status, network } = await api(path, { ...options, token });
    if (token !== currentSession?.token) throw Error("The session has changed.");
    if (status === 401) return sessionRevoked(), Promise.reject(Error("Sign in to continue."));
    if (ok) return data;
    const detail = data?.detail;
    const validation = Array.isArray(detail) ? detail.map(entry => entry.msg).join(". ") : "";
    throw Error(network ? "Cannot reach the server." : typeof detail === "string" ? detail
      : validation || "Could not complete the request. Try again.");
  }

  const options = (entries, selected) => entries.map(([value, label]) =>
    `<option value="${h(String(value))}"${value === selected ? " selected" : ""}>${h(label)}</option>`).join("");
  const select = (name, label, entries, value, attrs = "") =>
    `<div class="workflow-select-field"><label for="workflow-select-${name}">${h(label)}</label>
      <select id="workflow-select-${name}" name="${name}" ${attrs}>${options(entries, value)}</select></div>`;
  const input = (name, label, value = "", attrs = "") =>
    `<label>${h(label)}<input name="${name}" value="${h(value)}" ${attrs}></label>`;
  const textarea = (name, label, value, maxlength) =>
    `<label class="workflow-wide">${h(label)}<textarea name="${name}" rows="3" maxlength="${maxlength}">${h(value || "")}</textarea></label>`;
  const badge = (key, labels) => `<span class="workflow-badge is-${key}">${h(labels[key] || key)}</span>`;
  const primary = (type, label) => `<button class="btn-sm workflow-primary" type="button" data-workflow-new="${type}">${label}</button>`;
  const topicColor = topic => /^#[0-9a-f]{6}$/i.test(topic.color) ? topic.color : "#8b5cff";

  function setEditorError(message = "") {
    errorBox.textContent = message;
    errorBox.hidden = !message;
  }

  function openEditor(title, body, save, submitLabel = "Save changes") {
    $("workflowDialogTitle").textContent = title;
    fields.innerHTML = body;
    saveEditor = save;
    saveButton.textContent = submitLabel;
    saveButton.disabled = false;
    setEditorError();
    if (!dialog.open) dialog.showModal();
  }

  dialog.addEventListener("click", event => {
    if (event.target.closest("[data-workflow-close]") && !saveButton.disabled) dialog.close();
  });
  dialog.addEventListener("cancel", event => {
    if (saveButton.disabled) event.preventDefault();
  });
  dialog.addEventListener("close", () => {
    // A scope lookup can finish after the editor has been dismissed.
    editorRequest += 1;
  });
  $("workflowForm").addEventListener("submit", async event => {
    event.preventDefault();
    if (!saveEditor || saveButton.disabled) return;
    const token = currentSession?.token;
    setEditorError();
    saveButton.disabled = true;
    try {
      const result = await saveEditor(new FormData(event.currentTarget));
      if (result === false || token !== currentSession?.token) return;
      dialog.close();
      if (typeof result === "function") result();
    } catch (error) {
      if (token === currentSession?.token) setEditorError(error.message);
    } finally {
      saveButton.disabled = false;
    }
  });

  function renderError(root, message, retry) {
    root.innerHTML = `<div class="workflow-empty"><p>${h(message)}</p>
      <button type="button" class="btn-sm" data-workflow-retry="${retry}">Try again</button></div>`;
  }

  function adminHeading() {
    return adminView === "surveys"
      ? ["Surveys", "Create evaluation forms, publish them for students and close completed surveys.", "New survey"]
      : ["Topic categories", "Manage the words and phrases used to classify new feedback.", "New topic"];
  }

  function surveyRow(survey) {
    const lifecycle = { draft: "Publish", open: "Close survey", closed: "Reopen" }[survey.status];
    return `<article class="workflow-row">
      <div class="workflow-row-main">
        <div class="workflow-row-title"><h2>${h(survey.title)}</h2>${badge(survey.status, surveyStatuses)}</div>
        <p>${h(surveyKinds[survey.kind] || survey.kind)} · ${h(survey.semester)} · ${plural(survey.responses, "response")}</p>
      </div>
      <div class="workflow-row-actions">
        <button type="button" class="btn-sm" data-workflow-edit="${survey.id}">Edit</button>
        <button type="button" class="btn-sm" data-survey-lifecycle="${survey.id}">${lifecycle}</button>
      </div>
    </article>`;
  }

  function topicRow(topic) {
    const titleId = `topic-category-${topic.id}`;
    const keywords = topic.keywords || [];
    return `<article class="workflow-row workflow-topic-row">
      <div class="workflow-row-main">
        <div class="workflow-row-title"><span class="workflow-color" style="--topic-color:${topicColor(topic)}" aria-hidden="true"></span>
          <h2 id="${titleId}">${h(topic.name)}</h2>${badge(topic.is_active ? "active" : "inactive", { active: "Active", inactive: "Inactive" })}</div>
        ${keywords.length ? `<ul class="workflow-keywords" role="list" tabindex="0" aria-labelledby="${titleId}" data-no-i18n>
          ${keywords.map(word => `<li>${h(word)}</li>`).join("")}
        </ul>` : ""}
      </div>
      <button type="button" class="btn-sm" data-workflow-edit="${topic.id}">Edit</button>
    </article>`;
  }

  function renderAdminRows() {
    const list = $("workflowAdminRows");
    if (!list) return;
    const q = adminQuery.trim().toLowerCase();
    const records = adminData.filter(item => [item.title, item.name, item.semester, ...(item.keywords || [])]
      .filter(Boolean).some(value => value.toLowerCase().includes(q)));
    list.innerHTML = records.length ? records.map(adminView === "surveys" ? surveyRow : topicRow).join("")
      : `<p class="workflow-empty">${q ? "No results match your search." : adminView === "surveys" ? "No surveys yet." : "No topic categories yet."}</p>`;
  }

  async function loadAdminWorkspace(view, preserveSearch = false) {
    if (!roleIs("admin")) return;
    const opening = adminApp.hidden;
    if (opening) showPage("admin");
    if (!preserveSearch) adminQuery = "";
    adminView = view;
    adminData = [];
    const revision = ++adminRequest;
    $("adminUsersWorkspace").hidden = true;
    adminWorkspace.hidden = false;
    adminApp.querySelector('[data-nav="admin"]').removeAttribute("aria-current");
    for (const button of adminApp.querySelectorAll("[data-admin-workspace]")) {
      if (button.dataset.adminWorkspace === view) {
        button.setAttribute("aria-current", "page");
        if (opening) button.focus({ preventScroll: true });
      } else button.removeAttribute("aria-current");
    }
    const [title, description, create] = adminHeading();
    adminWorkspace.innerHTML = `<header class="adm-head"><div><h1>${title}</h1><p>${description}</p></div>${primary(view, create)}</header>
      <section class="workflow-surface" aria-label="${title}">
        <div class="workflow-toolbar">${input("workflowSearch", "Search", adminQuery, 'type="search" autocomplete="off"')}</div>
        <div id="workflowAdminRows" aria-live="polite"><p class="workflow-empty">Loading…</p></div>
      </section>`;
    try {
      const data = await request(`/admin/${view}`);
      if (revision !== adminRequest || adminWorkspace.hidden) return;
      adminData = view === "surveys" ? data.items : data;
      renderAdminRows();
    } catch (error) {
      if (revision === adminRequest && !adminWorkspace.hidden) renderError($("workflowAdminRows"), error.message, view);
    }
  }

  function questionRow(question = {}) {
    return `<div class="workflow-question">
      ${input("questionLabel", "Short label", question.label, 'required maxlength="40"')}
      ${input("questionText", "Rating statement", question.text, 'required maxlength="300"')}
      <button type="button" class="btn-sm" data-remove-question>Remove</button>
    </div>`;
  }

  function openSurveyEditor(survey = null) {
    const locked = Boolean(survey?.form_locked);
    const readOnly = locked ? " disabled" : "";
    const questions = survey?.questions || [{ label: "", text: "" }];
    const semester = survey?.semester || [...adminData].find(s => s.status === "open")?.semester || "";
    openEditor(survey ? "Edit survey" : "New survey", `<div class="workflow-fields">
      ${input("title", "Survey title", survey?.title, 'required minlength="3" maxlength="200"')}
      ${input("semester", "Semester", semester, 'required maxlength="24" placeholder="Fall 2026"' + readOnly)}
      ${select("kind", "Form type", Object.entries(surveyKinds), survey?.kind || "course", readOnly)}
      ${input("question", "Comment prompt", survey?.question || defaultPrompt, 'required maxlength="300"' + readOnly)}
      ${textarea("description", "Description for students", survey?.description, 2000)}
    </div>
    <fieldset class="workflow-questions"${readOnly}>
      <legend>Rating questions</legend>
      <p class="workflow-help">${locked ? "This form is published or has responses. You can edit its title and description." : "Students rate each statement from 1 to 5. A general survey can use a written response only."}</p>
      <div id="workflowQuestions">${questions.map(questionRow).join("")}</div>
      ${locked ? "" : '<button type="button" class="btn-sm" data-add-question>Add question</button>'}
    </fieldset>`, async data => {
      const labels = data.getAll("questionLabel");
      const statements = data.getAll("questionText");
      const body = {
        title: data.get("title"), description: data.get("description"),
        kind: locked ? survey.kind : data.get("kind"),
        semester: locked ? survey.semester : data.get("semester"),
        question: locked ? survey.question : data.get("question"),
        ...(locked ? {} : { questions: labels.map((label, i) => ({ label, text: statements[i] })) }),
      };
      await request(`/admin/surveys${survey ? "/" + survey.id : ""}`, { method: survey ? "PUT" : "POST", body });
      return () => { toast(survey ? "Survey saved." : "Draft survey created."); loadAdminWorkspace("surveys", true); };
    }, survey ? "Save changes" : "Create draft");
  }

  function openSurveyLifecycle(survey) {
    const closing = survey.status === "open";
    const label = closing ? "Close survey" : survey.status === "closed" ? "Reopen survey" : "Publish survey";
    openEditor(label, `<p><strong>${h(survey.title)}</strong></p>
      <p class="workflow-help">${closing ? "Students will stop seeing this form. Existing responses stay available."
        : "Students will see this form in Give feedback. Its questions will be locked while it is published."}</p>`, async () => {
      await request(`/admin/surveys/${survey.id}/status`, { method: "PATCH", body: { status: closing ? "closed" : "open" } });
      return () => { toast(closing ? "Survey closed." : "Survey published."); loadAdminWorkspace("surveys", true); };
    }, label);
  }

  function openTopicEditor(topic = null) {
    openEditor(topic ? "Edit topic category" : "New topic category", `<div class="workflow-fields">
      ${input("name", "Category name", topic?.name, 'required minlength="2" maxlength="80"')}
      ${input("color", "Chart color", topic?.color || "#8b5cff", 'type="color"')}
      ${textarea("keywords", "Keywords and phrases", (topic?.keywords || []).join("\n"), 8000)}
      <p class="workflow-help workflow-wide">Separate terms with commas or line breaks. Include terms in the languages students use.</p>
      <label class="workflow-check workflow-wide"><input type="checkbox" name="is_active"${topic?.is_active === false ? "" : " checked"}>Active in new analysis</label>
    </div>`, async data => {
      const body = { name: data.get("name"), color: data.get("color"), is_active: data.has("is_active"),
        keywords: data.get("keywords").split(/[\n,]/).map(word => word.trim()).filter(Boolean) };
      await request(`/admin/topics${topic ? "/" + topic.id : ""}`, { method: topic ? "PUT" : "POST", body });
      rspState.meta = null;
      return () => { toast("Topic category saved."); loadAdminWorkspace("topics", true); };
    });
  }

  document.addEventListener("click", event => {
    const nav = event.target.closest(".rail-nav [data-admin-workspace]");
    if (nav) loadAdminWorkspace(nav.dataset.adminWorkspace);
  });
  adminWorkspace.addEventListener("input", event => {
    if (event.target.name === "workflowSearch") {
      adminQuery = event.target.value;
      if (adminData.length) renderAdminRows();
    }
  });
  adminWorkspace.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !roleIs("admin")) return;
    if (button.dataset.workflowRetry) return loadAdminWorkspace(adminView, true);
    if (button.dataset.workflowNew) {
      return adminView === "surveys" ? openSurveyEditor() : openTopicEditor();
    }
    const item = adminData.find(record => record.id === Number(button.dataset.workflowEdit || button.dataset.surveyLifecycle));
    if (!item) return;
    if (button.dataset.surveyLifecycle) return openSurveyLifecycle(item);
    return adminView === "surveys" ? openSurveyEditor(item) : openTopicEditor(item);
  });

  function correctionToneOptions(name, selected) {
    return `<div class="correction-tone-options">${Object.entries(tones).map(([tone, label]) => `<label>
      <input class="fx-sr" type="radio" name="${name}" value="${tone}"${tone === selected ? " checked" : ""}>
      <span class="correction-tone-option is-${tone}">
        <span class="correction-tone-mark" aria-hidden="true">
          <svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m4 8 2.5 2.5L12 5"/></svg>
        </span>
        <span>${label}</span>
      </span>
    </label>`).join("")}</div>`;
  }

  function showCorrection(feedback, categories) {
    const overall = toneOf(feedback.sentiment);
    const chosen = new Map((feedback.topics || []).map(topic => {
      const tone = feedback.aspects?.[topic];
      return [topic, Object.hasOwn(tones, tone) ? tone : overall];
    }));
    const plus = '<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M10 4v12M4 10h12"/></svg>';
    openEditor("Correct analysis", `<div class="correction-fields">
      <figure class="correction-feedback">
        <figcaption><span>Student feedback</span><strong>${h(feedback.target)}</strong></figcaption>
        ${feedback.comment ? `<blockquote class="fx-text rsp-text">${highlightPh(feedback.comment)}</blockquote>`
          : '<p class="fx-text is-empty">No written comment, ratings only.</p>'}
      </figure>
      <fieldset class="correction-sentiment" aria-describedby="correctionSentimentHelp">
        <legend>Overall sentiment</legend>
        <p class="workflow-help" id="correctionSentimentHelp">Choose the tone of the feedback as a whole.</p>
        ${correctionToneOptions("sentiment", overall)}
      </fieldset>
      <section class="correction-topics" aria-labelledby="correctionTopicsHeading">
        <h3 id="correctionTopicsHeading">Topics mentioned</h3>
        <p class="workflow-help">Set the tone for each topic. Add missing topics or remove ones that do not apply.</p>
        <div class="correction-topic-list" id="workflowTopicLabels"></div>
        <details class="correction-topic-picker">
          <summary class="btn-sm">
            ${plus}<span>Choose a topic</span>
            <svg class="correction-picker-chevron" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m5 7.5 5 5 5-5"/></svg>
          </summary>
          <div class="correction-picker-panel">
            <label class="correction-picker-search">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 4 4"/></svg>
              <input type="search" aria-label="Search topics" placeholder="Search topics" autocomplete="off">
            </label>
            <span class="fx-sr" id="correctionAddTopicLabel">Add topic</span>
            <ul class="correction-picker-options"></ul>
            <p class="workflow-help correction-picker-empty" role="status" hidden>No matching topics</p>
          </div>
        </details>
        <p class="workflow-help correction-picker-unavailable" hidden>No topics available to add</p>
      </section>
      <label>Reason for correction (optional)<textarea name="reason" rows="2" maxlength="300"></textarea></label>
    </div>`, async data => {
      await request(`/admin/feedback/${feedback.id}/analysis`, { method: "PATCH", body: {
        sentiment: data.get("sentiment"), topics: [...chosen.keys()], aspects: Object.fromEntries(chosen), reason: data.get("reason"),
      } });
      return () => { toast("Analysis saved."); loadResponses(); };
    }, "Save correction");
    fields.scrollTop = 0;
    const list = $("workflowTopicLabels");
    const picker = fields.querySelector(".correction-topic-picker");
    const trigger = picker.querySelector("summary");
    const panel = picker.querySelector(".correction-picker-panel");
    const search = panel.querySelector("input");
    const topicOptions = panel.querySelector("ul");
    const empty = panel.querySelector(".correction-picker-empty");
    const unavailable = fields.querySelector(".correction-picker-unavailable");
    const activeCategories = categories.filter(category => category.is_active);

    function filterTopics() {
      const query = search.value.trim().toLocaleLowerCase();
      for (const option of topicOptions.children) {
        const name = option.querySelector(".correction-picker-name").textContent;
        option.hidden = !name.toLocaleLowerCase().includes(query) && !option.dataset.topicName.toLocaleLowerCase().includes(query);
      }
      empty.hidden = Boolean(topicOptions.querySelector("li:not([hidden])"));
      topicOptions.scrollTop = 0;
    }

    const render = () => {
      list.innerHTML = [...chosen].map(([topic, tone], i) => `<div class="correction-topic" data-topic-index="${i}">
        <strong id="correction-topic-${i}">${h(topic)}</strong>
        <fieldset class="correction-topic-tone" aria-labelledby="correction-tone-${i} correction-topic-${i}">
          <legend class="fx-sr" id="correction-tone-${i}">Topic sentiment</legend>
          ${correctionToneOptions(`topicTone${i}`, tone)}
        </fieldset>
        <button type="button" class="btn-sm correction-remove" data-remove-topic="${i}" aria-labelledby="correction-remove-${i} correction-topic-${i}">
          <span id="correction-remove-${i}">Remove</span>
        </button>
      </div>`).join("") || '<p class="correction-empty">No topics selected.</p>';
      const available = activeCategories.filter(category => !chosen.has(category.name));
      picker.hidden = !available.length;
      unavailable.hidden = Boolean(available.length);
      topicOptions.innerHTML = available.map(category => `<li data-topic-name="${h(category.name)}">
        <button type="button" data-add-topic="${h(category.id)}" aria-labelledby="correctionAddTopicLabel correction-available-${h(category.id)}">
          <span class="workflow-color" style="--topic-color:${topicColor(category)}" aria-hidden="true"></span>
          <span class="correction-picker-name" id="correction-available-${h(category.id)}">${h(category.name)}</span>
          ${plus}
        </button>
      </li>`).join("");
      filterTopics();
    };
    list.addEventListener("change", event => {
      const radio = event.target;
      if (!radio.matches('input[type="radio"]:checked')) return;
      const { topicIndex } = radio.closest("[data-topic-index]").dataset;
      chosen.set([...chosen.keys()][Number(topicIndex)], radio.value);
    });
    list.addEventListener("click", event => {
      const button = event.target.closest("[data-remove-topic]");
      if (!button) return;
      chosen.delete([...chosen.keys()][Number(button.dataset.removeTopic)]);
      render();
      const destination = picker.hidden
        ? list.querySelector("[data-remove-topic]") || fields.querySelector('[name="sentiment"]:checked')
        : picker.open ? search : trigger;
      destination.focus();
    });
    picker.addEventListener("toggle", () => {
      if (!picker.open || !dialog.open) return;
      search.value = "";
      filterTopics();
      search.focus({ preventScroll: true });
      panel.scrollIntoView({ block: "nearest" });
    });
    picker.addEventListener("keydown", event => {
      if (event.key === "Enter" && event.target === search) event.preventDefault();
      if (event.key === "Escape" && picker.open) {
        event.preventDefault();
        picker.open = false;
        trigger.focus();
      }
    });
    search.addEventListener("input", filterTopics);
    topicOptions.addEventListener("click", event => {
      const button = event.target.closest("[data-add-topic]");
      const category = button && activeCategories.find(item => String(item.id) === button.dataset.addTopic);
      if (!category || chosen.has(category.name)) return;
      chosen.set(category.name, fields.querySelector('[name="sentiment"]:checked').value);
      picker.open = false;
      render();
      list.lastElementChild.querySelector("input:checked").focus();
    });
    render();
  }

  const actionTarget = action => action.course_id ? `course:${action.course_id}` : action.service_id
    ? `service:${action.service_id}` : action.department_id ? `department:${action.department_id}` : "";
  const targetParams = target => {
    const [kind, id] = target.split(":");
    return id ? { [`${kind}_id`]: Number(id) } : {};
  };

  function actionRow(action) {
    const saving = pendingActionStatuses.has(action.id);
    return `<article class="workflow-row workflow-action-row">
      <div class="workflow-row-main">
        <div class="workflow-row-title"><h2 id="action-title-${action.id}">${h(action.title)}</h2></div>
        <p>${h([action.topic || "Unlinked action", action.target, action.owner].filter(Boolean).join(" · "))}</p>
        ${action.description ? `<p class="workflow-description">${h(action.description)}</p>` : ""}
        ${action.due_date ? `<p class="${action.overdue ? "workflow-overdue" : ""}">${action.overdue ? "Overdue" : "Due"} · <time datetime="${h(action.due_date)}">${h(action.due_date)}</time></p>` : ""}
      </div>
      <div class="workflow-action-statuses" role="group" data-action-id="${action.id}"
        aria-labelledby="action-status-${action.id} action-title-${action.id}"${saving ? ' aria-busy="true" aria-disabled="true"' : ""}>
        <span class="fx-sr" id="action-status-${action.id}">Action status</span>
        ${Object.entries(actionStatuses).map(([status, label]) => `<button type="button" class="btn-sm is-${status}"
          data-action-status="${status}" aria-pressed="${action.status === status}">${label}</button>`).join("")}
      </div>
      <button type="button" class="btn-sm" data-edit-action="${action.id}">Edit</button>
    </article>`;
  }

  function renderActions() {
    const filters = [["", "All actions"], ...Object.entries(actionStatuses)];
    const visible = actions.filter(action => !actionFilter || action.status === actionFilter);
    actionsWorkspace.innerHTML = `<header class="adm-head"><div><h1>Improvement actions</h1>
      <p>Assign follow-up work to recurring feedback problems and track its status.</p></div>${primary("action", "New action")}</header>
      <div class="workflow-segments" role="group" aria-label="Filter by status">${filters.map(([value, label]) => `
        <button type="button" class="btn-sm" data-action-filter="${value}" aria-pressed="${actionFilter === value}">
          ${label} <b>${actions.filter(action => !value || action.status === value).length}</b></button>`).join("")}</div>
      <div class="workflow-surface" aria-live="polite">${visible.length ? visible.map(actionRow).join("")
        : '<p class="workflow-empty">No actions in this view.</p>'}</div>`;
  }

  async function loadActions() {
    if (!roleIs("manager")) return;
    const revision = ++actionsRequest;
    actionsWorkspace.innerHTML = '<h1 class="workflow-heading">Improvement actions</h1><p class="workflow-empty">Loading…</p>';
    try {
      const data = await request("/actions");
      if (revision !== actionsRequest) return;
      actions = data;
      renderActions();
    } catch (error) {
      if (revision === actionsRequest) renderError(actionsWorkspace, error.message, "actions");
    }
  }

  async function openActionEditor(action = null, context = {}) {
    const chosenTarget = action ? actionTarget(action) : context.target || "";
    const revision = ++editorRequest;
    let meta;
    try {
      meta = rspState.meta || await request("/meta");
    } catch (error) {
      if (revision === editorRequest) toast(error.message);
      return;
    }
    if (revision !== editorRequest || !roleIs("manager")) return;
    const targets = [["", currentSession.user.department_id ? "My department" : "University-wide"],
      ...meta.departments.map(d => [`department:${d.id}`, d.name]),
      ...meta.courses.map(c => [`course:${c.id}`, `${c.code} — ${c.title}`]),
      ...meta.services.map(s => [`service:${s.id}`, s.name])];
    openEditor(action ? "Edit improvement action" : "New improvement action", `<div class="workflow-fields">
      ${input("title", "Action title", action?.title, 'required minlength="3" maxlength="200"')}
      ${select("target", "Action scope", targets, chosenTarget)}
      ${select("topic", "Recurring feedback problem", [["", "Choose a problem"]], "", 'required disabled')}
      ${input("owner", "Assigned to", action?.owner, 'maxlength="160"')}
      ${input("due_date", "Due date", action?.due_date || "", 'type="date"')}
      ${select("status", "Status", Object.entries(actionStatuses), action?.status || "planned")}
      ${textarea("description", "What will be done?", action?.description, 2000)}
      <p class="workflow-help workflow-wide" id="workflowProblemHint" aria-live="polite"></p>
    </div>`, async data => {
      const topic = data.get("topic");
      if (!topic) return setEditorError("Choose a recurring feedback problem."), false;
      const body = { title: data.get("title"), topic, owner: data.get("owner"), status: data.get("status"),
        due_date: data.get("due_date") || null, description: data.get("description"), ...targetParams(data.get("target")) };
      await request(`/actions${action ? "/" + action.id : ""}`, { method: action ? "PUT" : "POST", body });
      return () => {
        actionFilter = "";
        toast(action ? "Action saved." : "Improvement action created.");
        selectManagerView("actions");
      };
    }, action ? "Save changes" : "Create action");
    const target = fields.querySelector('[name="target"]');
    const topic = fields.querySelector('[name="topic"]');
    const hint = $("workflowProblemHint");
    let lookup = 0;
    const loadProblems = async (selected = "") => {
      const seq = ++lookup;
      topic.disabled = true;
      topic.innerHTML = options([["", "Loading…"]], "");
      hint.textContent = "";
      try {
        const problems = await request(`/actions/problems${queryString(targetParams(target.value))}`);
        if (seq !== lookup || revision !== editorRequest || !dialog.open) return;
        const available = problems.map(p => [p.topic, `${p.topic} · ${plural(p.negative, "negative mention")}`]);
        if (action?.topic && target.value === chosenTarget && !available.some(([v]) => v === action.topic)) {
          available.push([action.topic, action.topic]);
        }
        topic.innerHTML = options([["", "Choose a problem"], ...available], selected);
        topic.disabled = !available.length;
        hint.textContent = available.length ? "" : "No recurring negative themes in this scope. Choose a different scope.";
      } catch (error) {
        if (seq === lookup && revision === editorRequest && dialog.open) {
          topic.innerHTML = options([["", "Choose a problem"]], "");
          hint.textContent = error.message;
        }
      }
    };
    target.addEventListener("change", () => loadProblems());
    loadProblems(action?.topic || context.topic);
  }

  actionsWorkspace.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (!button || !roleIs("manager")) return;
    if (button.dataset.workflowRetry) return loadActions();
    if (button.hasAttribute("data-action-filter")) {
      actionFilter = button.dataset.actionFilter;
      renderActions();
      actionsWorkspace.querySelector(`[data-action-filter="${actionFilter}"]`).focus();
    } else if (button.dataset.actionStatus) updateActionStatus(button);
    else if (button.dataset.workflowNew) openActionEditor();
    else if (button.dataset.editAction) openActionEditor(actions.find(action => action.id === Number(button.dataset.editAction)));
  });

  async function updateActionStatus(button) {
    const group = button.closest("[data-action-id]");
    const id = Number(group.dataset.actionId);
    const status = button.dataset.actionStatus;
    const action = actions.find(item => item.id === id);
    if (!action || action.status === status || pendingActionStatuses.has(id)) return;

    const token = currentSession.token;
    pendingActionStatuses.add(id);
    group.setAttribute("aria-busy", "true");
    group.setAttribute("aria-disabled", "true");
    let updated;
    try {
      updated = await request(`/actions/${id}/status`, { method: "PATCH", body: { status } });
    } catch (error) {
      if (currentSession?.token === token) toast(error.message);
    }
    if (currentSession?.token !== token) return;

    pendingActionStatuses.delete(id);
    const groupSelector = `[data-action-id="${id}"]`;
    const currentGroup = actionsWorkspace.querySelector(groupSelector);
    currentGroup?.removeAttribute("aria-busy");
    currentGroup?.removeAttribute("aria-disabled");
    if (!updated) return;

    actions = actions.map(item => item.id === id ? updated : item);
    if (!actionsWorkspace.hidden) {
      const restoreFocus = currentGroup?.contains(document.activeElement);
      renderActions();
      if (restoreFocus) {
        (actionsWorkspace.querySelector(`${groupSelector} [aria-pressed="true"]`)
          || actionsWorkspace.querySelector(`[data-action-filter="${actionFilter}"]`)).focus({ preventScroll: true });
      }
    }
    toast("Action status updated.");
  }

  fields.addEventListener("click", event => {
    const button = event.target.closest("button");
    if (button?.hasAttribute("data-add-question")) {
      const list = $("workflowQuestions");
      if (list.children.length >= 30) return;
      list.insertAdjacentHTML("beforeend", questionRow());
      list.lastElementChild.querySelector("input").focus();
    } else if (button?.hasAttribute("data-remove-question")) {
      button.closest(".workflow-question").remove();
      fields.querySelector("[data-add-question]").focus();
    }
  });
  responsesApp.addEventListener("click", async event => {
    const problem = event.target.closest("[data-action-topic]");
    if (problem && roleIs("manager")) {
      const context = { topic: problem.dataset.actionTopic,
        target: rspState.target || (rspState.department_id ? `department:${rspState.department_id}` : "") };
      return openActionEditor(null, context);
    }
    const button = event.target.closest("[data-correct-feedback]");
    if (!button || !roleIs("admin")) return;
    const feedback = rspState.data?.items.find(item => item.id === Number(button.dataset.correctFeedback));
    if (!feedback) return;
    const revision = ++editorRequest;
    button.disabled = true;
    try {
      const categories = await request("/admin/topics");
      if (revision === editorRequest && roleIs("admin")) showCorrection(feedback, categories);
    } catch (error) {
      if (revision === editorRequest) toast(error.message);
    } finally {
      button.disabled = false;
    }
  });
  document.addEventListener("workflow-actions-open", loadActions);
  document.addEventListener("workflow-reset", () => {
    adminRequest += 1;
    actionsRequest += 1;
    editorRequest += 1;
    adminData = actions = [];
    pendingActionStatuses.clear();
    adminQuery = actionFilter = "";
    adminWorkspace.replaceChildren();
    actionsWorkspace.replaceChildren();
    if (dialog.open) dialog.close();
  });
})();
