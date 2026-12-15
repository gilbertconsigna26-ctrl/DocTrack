let records = [];
const body = document.getElementById('recordsBody');
const emptyState = document.getElementById('emptyState');
const summary = document.getElementById('recordSummary');
const searchInput = document.getElementById('searchInput');
const monthFilter = document.getElementById('monthFilter');
const timeFilter = document.getElementById('timeFilter');
const modalBackdrop = document.getElementById('modalBackdrop');
const toast = document.getElementById('toast');
let sortKey = 'code';
let sortDirection = 1;
let currentView = 'Documents';
let trackingMode = false;
let sessionUser = null;
let officeList = [];
let editingId = null;
let editingUserId = null;
let trackingHistory = [];
let cropImage = null;
let cropFileName = 'profile-picture.png';
let cropOffsetX = 0;
let cropOffsetY = 0;
let cropDragStart = null;
let lastIncomingCount = null;
let managedUsers = [];
let managedOffices = [];
let managedDocumentTypes = [];
let userPage = 1;
let userPageSize = 10;
let editingOfficeId = null;
let editingDocumentTypeId = null;
let trackSearchTimer = null;
let chatContacts = [];
let selectedChatUserId = null;
let chatRefreshTimer = null;
let chatRefreshInProgress = false;
let lastChatUnreadCount = null;
const idleTimeoutMs = 15 * 60 * 1000;
let lastUserActivity = Date.now();
let idleLogoutTimer = null;

function resetIdleTimer() {
  if (!sessionUser) return;
  const now = Date.now();
  if (now - lastUserActivity >= idleTimeoutMs) {
    logout('You were signed out after 15 minutes of inactivity. Sign in again.');
    return;
  }
  lastUserActivity = now;
  if (idleLogoutTimer) clearTimeout(idleLogoutTimer);
  idleLogoutTimer = setTimeout(() => logout('You were signed out after 15 minutes of inactivity. Sign in again.'), idleTimeoutMs);
}

['pointerdown', 'keydown', 'input'].forEach(eventName => document.addEventListener(eventName, resetIdleTimer));
window.addEventListener('scroll', resetIdleTimer, { passive: true });
document.addEventListener('visibilitychange', () => {
  if (!document.hidden && sessionUser && Date.now() - lastUserActivity >= idleTimeoutMs) {
    logout('You were signed out after 15 minutes of inactivity. Sign in again.');
  }
});

function officesMatch(first, second) {
  return String(first || '').trim().toLowerCase() === String(second || '').trim().toLowerCase();
}

async function api(action, options = {}) {
  const isFormData = options.body instanceof FormData;
  const activityHeader = sessionUser && Date.now() - lastUserActivity < 60_000 ? { 'X-User-Activity': '1' } : {};
  const response = await fetch(`api.php?action=${action}`, { credentials: 'same-origin', ...options, headers: { ...(isFormData ? {} : { 'Content-Type': 'application/json' }), ...activityHeader, ...(options.headers || {}) } });
  const data = await response.json();
  if (!response.ok || data.ok === false) {
    if (response.status === 401 && action !== 'login' && action !== 'session') {
      showLogin('Your session expired or is no longer active. Sign in again.');
    }
    throw new Error(data.message || 'Request failed.');
  }
  return data;
}
async function verifyDocumentByCode(code) {
  const response = await fetch(`api.php?action=verify_document&code=${encodeURIComponent(code)}`, { credentials: 'same-origin' });
  const data = await response.json();
  if (!response.ok || data.ok === false) throw new Error(data.message || 'Document not found.');
  return data;
}
function getVerificationCodeFromUrl() {
  const params = new URLSearchParams(window.location.search);
  return (params.get('track') || params.get('verify') || '').trim();
}

function parseDateValue(value) {
  if (!value) return null;
  const date = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? null : date;
}
function normalizeTrackingCode(value) {
  const code = String(value || '').trim();
  const match = code.match(/^(\d{4})(\d{2})(\d{2})(\d{3,})$/);
  if (!match) return code;
  const date = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])));
  if (date.getUTCFullYear() !== Number(match[1]) || date.getUTCMonth() !== Number(match[2]) - 1 || date.getUTCDate() !== Number(match[3])) return code;
  return `${match[1]}-${match[2]}-${match[3]}-${match[4]}`;
}
function normalizeMonthFilterValue(value) {
  if (!value) return '';
  const date = parseDateValue(value);
  if (!date) return value;
  return `${date.getMonth() + 1}/${date.getDate()}/${String(date.getFullYear()).slice(-2)}`;
}
function formatMonthValue(value) {
  const date = parseDateValue(value);
  if (!date) return '';
  return `${date.getMonth() + 1}/${date.getDate()}/${String(date.getFullYear()).slice(-2)}`;
}
function formatTimeBucket(value) {
  const date = parseDateValue(value);
  if (!date) return '';
  const hour = date.getHours();
  if (hour < 6) return '00:00-05:59';
  if (hour < 12) return '06:00-11:59';
  if (hour < 18) return '12:00-17:59';
  return '18:00-23:59';
}
function formatTimeLabel(value) {
  const bucket = formatTimeBucket(value);
  if (!bucket) return '-';
  const labels = {
    '00:00-05:59': '12:00 AM - 5:59 AM',
    '06:00-11:59': '6:00 AM - 11:59 AM',
    '12:00-17:59': '12:00 PM - 5:59 PM',
    '18:00-23:59': '6:00 PM - 11:59 PM'
  };
  return labels[bucket] || '-';
}
async function loadRecords() {
  try {
    if (currentView === 'Logs' && !trackingMode) {
      const data = await api('logs');
      renderLogs(data.logs);
      refreshCounts();
      return;
    }
    const query = trackingMode
      ? normalizeTrackingCode(document.getElementById('barcodeInput').value)
      : searchInput.value.trim();
    if (trackingMode && !query) {
      records = [];
      trackingHistory = [];
      renderRecords();
      renderTrackResult();
      return;
    }
    const monthValue = monthFilter ? normalizeMonthFilterValue(monthFilter.value) : '';
    const timeValue = timeFilter ? timeFilter.value : '';
    if (trackingMode && !sessionUser && query) {
      const data = await verifyDocumentByCode(query);
      records = data.document ? [data.document] : [];
      trackingHistory = data.history || [];
      renderRecords();
      renderTrackResult();
      return;
    }
    const params = trackingMode ? `&track=${encodeURIComponent(query)}&month=${encodeURIComponent(monthValue)}&time=${encodeURIComponent(timeValue)}` : `&module=${encodeURIComponent(currentView)}&search=${encodeURIComponent(query)}&month=${encodeURIComponent(monthValue)}&time=${encodeURIComponent(timeValue)}`;
    const data = await api('documents' + params);
    records = data.documents;
    trackingHistory = data.history || [];
    renderRecords();
    if (trackingMode) renderTrackResult();
    refreshCounts();
    updateIncomingNotice();
  } catch (error) {
    if (error.message === 'Authentication required.') showLogin();
    else showToast(error.message);
  }
}
function openChatWidget() {
  document.getElementById('chatPanel').hidden = false;
  document.getElementById('chatLauncher').hidden = true;
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
  loadChatContacts();
}
function closeChatWidget() {
  document.getElementById('chatPanel').hidden = true;
  document.getElementById('chatLauncher').hidden = false;
}
function renderChatContacts() {
  const contactsElement = document.getElementById('chatContacts');
  const searchInput = document.getElementById('chatSearch');
  const normalizeSearchText = value => String(value || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
  const searchQuery = normalizeSearchText(searchInput?.value);
  const unreadTotal = chatContacts.reduce((total, contact) => total + Number(contact.unread_count || 0), 0);
  const unreadBadge = document.querySelector('#chatLauncher .chat-unread-badge');
  unreadBadge.textContent = unreadTotal;
  unreadBadge.hidden = unreadTotal === 0;
  document.getElementById('chatLauncher').setAttribute('aria-label', unreadTotal ? `Open Personal Chat, ${unreadTotal} unread messages` : 'Open Personal Chat');
  if (!chatContacts.length) {
    contactsElement.innerHTML = '<div class="chat-empty">No other active staff accounts are available yet.</div>';
    return;
  }
  const visibleContacts = chatContacts.filter(contact => {
    if (!searchQuery) return true;
    const roleName = contact.role === 'administrator' ? 'administrator admin' : 'office user user';
    const searchableText = normalizeSearchText(`${contact.full_name || ''} ${contact.office || ''} ${roleName}`);
    return searchableText.includes(searchQuery);
  });
  if (!visibleContacts.length) {
    contactsElement.innerHTML = '<div class="chat-empty">No matching staff accounts found.</div>';
    return;
  }
  contactsElement.innerHTML = visibleContacts.map(contact => {
    const initials = String(contact.full_name || '?').trim().split(/\s+/).slice(0, 2).map(name => name[0]).join('').toUpperCase();
    const unreadCount = Number(contact.unread_count || 0);
    const roleName = contact.role === 'administrator' ? 'Admin' : 'User';
    const preview = contact.last_message || `${roleName} · ${contact.office}`;
    return `<div class="chat-contact-row"><button type="button" class="chat-contact${Number(contact.id) === Number(selectedChatUserId) ? ' is-selected' : ''}" data-chat-user="${contact.id}"><span class="chat-contact-avatar">${escapeHtml(initials)}</span><span class="chat-contact-copy"><strong>${escapeHtml(contact.full_name)}</strong><small>${escapeHtml(roleName)} · ${escapeHtml(contact.office)}</small></span>${unreadCount ? `<span class="chat-contact-unread">${unreadCount}</span>` : ''}</button><button type="button" class="chat-delete-button" data-delete-chat="${contact.id}" aria-label="Delete chat with ${escapeHtml(contact.full_name)}" title="Delete chat">▤ <span>Delete chat</span></button></div>`;
  }).join('');
  contactsElement.querySelectorAll('.chat-contact').forEach(button => button.addEventListener('click', async () => {
    selectedChatUserId = Number(button.dataset.chatUser);
    renderChatContacts();
    await loadChatMessages();
  }));
  contactsElement.querySelectorAll('.chat-delete-button').forEach(button => button.addEventListener('click', () => deleteChat(Number(button.dataset.deleteChat))));
}
async function loadChatContacts() {
  if (!sessionUser || chatRefreshInProgress) return;
  chatRefreshInProgress = true;
  try {
    const data = await api('chat_contacts');
    chatContacts = data.contacts;
    if (!chatContacts.some(contact => Number(contact.id) === Number(selectedChatUserId))) selectedChatUserId = null;
    const unreadTotal = chatContacts.reduce((total, contact) => total + Number(contact.unread_count || 0), 0);
    if (lastChatUnreadCount === null || unreadTotal > lastChatUnreadCount) {
      const newMessages = lastChatUnreadCount === null ? unreadTotal : unreadTotal - lastChatUnreadCount;
      if (newMessages > 0) showToast(`You have ${newMessages} personal message${newMessages === 1 ? '' : 's'}.`);
    }
    lastChatUnreadCount = unreadTotal;
    renderChatContacts();
    if (!document.getElementById('chatPanel').hidden) await loadChatMessages();
  } catch (error) {
    if (error.message === 'Authentication required.') showLogin();
    else showToast(error.message);
  } finally {
    chatRefreshInProgress = false;
  }
}
function startChatNotifications() {
  if (chatRefreshTimer) clearInterval(chatRefreshTimer);
  lastChatUnreadCount = null;
  loadChatContacts();
  chatRefreshTimer = setInterval(loadChatContacts, 5000);
}
async function loadChatMessages() {
  const header = document.getElementById('chatConversationHeader');
  const messagesElement = document.getElementById('chatMessages');
  const messageInput = document.getElementById('chatMessageInput');
  const sendButton = document.getElementById('sendChatButton');
  const contactId = Number(selectedChatUserId);
  const contact = chatContacts.find(item => Number(item.id) === contactId);
  if (!contact) {
    header.innerHTML = '<strong>Choose a colleague to start chatting</strong>';
    messagesElement.innerHTML = '<div class="chat-empty">Your private conversation will appear here.</div>';
    messageInput.disabled = true;
    sendButton.disabled = true;
    return;
  }
  header.innerHTML = `<strong>${escapeHtml(contact.full_name)}</strong><span>${escapeHtml(contact.office)} · Private conversation</span>`;
  messageInput.disabled = false;
  sendButton.disabled = false;
  try {
    const data = await api(`chat_messages&user_id=${encodeURIComponent(contactId)}`);
    if (Number(selectedChatUserId) !== contactId) return;
    messagesElement.innerHTML = data.messages.length ? data.messages.map(message => {
      const sentByCurrentUser = Number(message.sender_id) === Number(sessionUser.id);
      return `<article class="chat-message${sentByCurrentUser ? ' is-sent' : ''}"><p>${escapeHtml(message.message).replace(/\n/g, '<br>')}</p><time>${escapeHtml(formatPrintDateTime(message.created_at))}</time></article>`;
    }).join('') : '<div class="chat-empty">No messages yet. Send a private message to get started.</div>';
    contact.unread_count = 0;
    renderChatContacts();
    messagesElement.scrollTop = messagesElement.scrollHeight;
  } catch (error) {
    if (error.message === 'Authentication required.') showLogin();
    else showToast(error.message);
  }
}
async function deleteChat(contactId) {
  const contact = chatContacts.find(item => Number(item.id) === contactId);
  if (!contact || !window.confirm(`Delete the conversation with ${contact.full_name} for both participants? This cannot be undone.`)) return;
  try {
    const result = await api('delete_chat', { method: 'POST', body: JSON.stringify({ user_id: contactId }) });
    if (Number(selectedChatUserId) === contactId) {
      selectedChatUserId = null;
      document.getElementById('chatConversationHeader').innerHTML = '<strong>Choose a colleague to start chatting</strong>';
      document.getElementById('chatMessages').innerHTML = '<div class="chat-empty">Your private conversation will appear here.</div>';
      document.getElementById('chatMessageInput').disabled = true;
      document.getElementById('sendChatButton').disabled = true;
    }
    await loadChatContacts();
    showToast(result.message);
  } catch (error) {
    showToast(error.message);
  }
}
function renderLogs(logs) {
  document.querySelector('thead tr').innerHTML = '<th>Log ID</th><th>Document Code</th><th>Action</th><th>Actor</th><th>Remark</th><th>Date and time</th><th>Result</th>';
  body.innerHTML = logs.map(log => `<tr><td>${log.id}</td><td>${log.document_code || '-'}</td><td>${log.action}</td><td>${log.actor}</td><td>${escapeHtml(log.remark || '-')}</td><td>${log.created_at}</td><td><span class="log-status">Recorded</span>${sessionUser?.role === 'administrator' ? `<button class="action-btn log-delete-action" title="Delete log" aria-label="Delete log" data-log-id="${log.id}"><i data-lucide="trash-2"></i></button>` : ''}</td></tr>`).join('');
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
  emptyState.hidden = logs.length > 0;
  summary.textContent = logs.length ? `Showing 1 to ${logs.length} of ${logs.length} entries` : 'Showing 0 to 0 of 0 entries';
  document.getElementById('recordCount').textContent = `${logs.length} logs`;
  document.querySelector('.pagination .current').textContent = logs.length ? '1' : '0';
  document.getElementById('trackResult').hidden = true;
  body.querySelectorAll('.log-delete-action').forEach(button => button.addEventListener('click', () => deleteLog(button.dataset.logId)));
}
async function deleteLog(logId) {
  if (!window.confirm('Delete this log entry? This action cannot be undone.')) return;
  try {
    const result = await api('delete_log', { method: 'POST', body: JSON.stringify({ id: logId }) });
    await loadRecords();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
async function loadOffices() {
  try {
    const data = await api('offices');
    officeList = data.offices;
    document.getElementById('targetOffice').innerHTML = '<option value="">Select destination office</option>' + officeList.map(office => `<option value="${escapeHtml(office)}">${escapeHtml(office)}</option>`).join('');
    document.querySelector('[name="office"]').innerHTML = '<option value="">Select office</option>' + officeList.map(office => `<option value="${escapeHtml(office)}">${escapeHtml(office)}</option>`).join('');
  } catch (error) { showToast(error.message); }
}
async function loadDocumentTypes() {
  try {
    const data = await api('document_types');
    managedDocumentTypes = data.document_types;
    const select = document.getElementById('documentTypeSelect');
    const selectedType = select.value;
    select.innerHTML = managedDocumentTypes.map(type => `<option value="${escapeHtml(type.name)}">${escapeHtml(type.name)}</option>`).join('');
    if (managedDocumentTypes.some(type => type.name === selectedType)) select.value = selectedType;
    renderDocumentTypes();
  } catch (error) { showToast(error.message); }
}
function renderDocumentTypes() {
  const list = document.getElementById('documentTypeList');
  if (!list) return;
  list.innerHTML = managedDocumentTypes.length
    ? `<table class="user-table"><thead><tr><th>Document type</th><th>Actions</th></tr></thead><tbody>${managedDocumentTypes.map(type => `<tr><td>${escapeHtml(type.name)}</td><td class="user-actions"><button type="button" class="user-edit-btn" title="Edit document type" aria-label="Edit ${escapeHtml(type.name)}" data-document-type-id="${type.id}"><i data-lucide="pencil"></i></button><button type="button" class="user-delete-btn" title="Delete document type" aria-label="Delete ${escapeHtml(type.name)}" data-document-type-id="${type.id}"><i data-lucide="trash-2"></i></button></td></tr>`).join('')}</tbody></table>`
    : '<div class="user-empty">No document types have been added.</div>';
  list.querySelectorAll('.user-edit-btn').forEach(button => button.addEventListener('click', () => {
    const type = managedDocumentTypes.find(item => String(item.id) === button.dataset.documentTypeId);
    if (type) editDocumentType(type);
  }));
  list.querySelectorAll('.user-delete-btn').forEach(button => button.addEventListener('click', () => {
    const type = managedDocumentTypes.find(item => String(item.id) === button.dataset.documentTypeId);
    if (type) deleteDocumentType(type);
  }));
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
}
async function refreshCounts() {
  try {
    const data = await api('counts');
    document.querySelectorAll('.nav-item[data-view]').forEach(item => {
      const badge = item.querySelector('b');
      if (badge && data.counts[item.dataset.view] !== undefined) badge.textContent = data.counts[item.dataset.view];
    });
  } catch (error) { showToast(error.message); }
}
async function updateIncomingNotice() {
  if (!sessionUser) { document.getElementById('incomingNotice').hidden = true; return; }
  try {
    const data = await api('documents&module=Incoming');
    const count = data.documents.length;
    const notice = document.getElementById('incomingNotice');
    const noticeText = document.getElementById('incomingNoticeText');
    const incomingBadge = document.querySelector('[data-view="Incoming"] b');
    if (count === 0) {
      notice.hidden = true;
      notice.classList.remove('incoming-alert');
      if (incomingBadge) incomingBadge.textContent = '0';
      lastIncomingCount = 0;
      return;
    }
    notice.hidden = false;
    notice.classList.add('incoming-alert');
    noticeText.textContent = sessionUser.role === 'administrator'
      ? `${count} incoming document${count === 1 ? '' : 's'} waiting for administrator acceptance.`
      : `${count} incoming document${count === 1 ? '' : 's'} need${count === 1 ? 's' : ''} your acceptance.`;
    if (lastIncomingCount === null || count > lastIncomingCount) {
      showToast(`Incoming notification: ${count} document${count === 1 ? '' : 's'} waiting for acceptance.`);
    }
    lastIncomingCount = count;
    if (incomingBadge) incomingBadge.textContent = count;
  } catch (error) { showToast(error.message); }
}
function renderRecords() {
  document.querySelector('thead tr').innerHTML = '<th data-sort="code">Code <span>↕</span></th><th data-sort="title">Subject <span>↕</span></th><th data-sort="content">Action <span>↕</span></th><th data-sort="type">Type <span>↕</span></th><th data-sort="created_at">Month <span>↕</span></th><th data-sort="created_at">Time <span>↕</span></th><th>Action</th>';
  let filtered = records.slice();
  const monthSelection = monthFilter ? normalizeMonthFilterValue(monthFilter.value) : '';
  const timeSelection = timeFilter ? timeFilter.value : '';
  if (monthSelection) {
    filtered = filtered.filter(record => formatMonthValue(record.created_at) === monthSelection);
  }
  if (timeSelection) {
    filtered = filtered.filter(record => formatTimeBucket(record.created_at) === timeSelection);
  }
  filtered.sort((a, b) => {
    const left = sortKey === 'created_at' ? (parseDateValue(a.created_at)?.getTime() ?? 0) : String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? ''));
    const right = sortKey === 'created_at' ? (parseDateValue(b.created_at)?.getTime() ?? 0) : String(b[sortKey] ?? '').localeCompare(String(a[sortKey] ?? ''));
    return sortKey === 'created_at' ? (left - right) * sortDirection : String(a[sortKey] ?? '').localeCompare(String(b[sortKey] ?? '')) * sortDirection;
  });
  const visibleRecords = filtered.slice(0, Number(document.getElementById('pageSize').value));
  body.innerHTML = visibleRecords.map(record => `<tr><td>${record.code}</td><td>${record.title}</td><td>${record.content}</td><td>${record.type}</td><td>${formatMonthValue(record.created_at) || '-'}</td><td>${formatTimeLabel(record.created_at)}</td><td class="row-actions"><button class="action-btn view-action" title="View record" aria-label="View record" data-code="${record.code}"><i data-lucide="eye"></i></button><button class="action-btn print-action" title="Print record" aria-label="Print record" data-code="${record.code}"><i data-lucide="printer"></i></button>${sessionUser ? `<button class="action-btn edit-action" title="Edit record" aria-label="Edit record" data-code="${record.code}"><i data-lucide="pencil"></i></button>` : ''}${sessionUser?.role === 'administrator' ? `<button class="action-btn delete-action" title="Delete record" aria-label="Delete record" data-code="${record.code}"><i data-lucide="trash-2"></i></button>` : ''}</td></tr>`).join('');
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
  emptyState.hidden = filtered.length > 0;
  summary.textContent = filtered.length ? `Showing 1 to ${filtered.length} of ${filtered.length} entries` : 'Showing 0 to 0 of 0 entries';
  document.getElementById('recordCount').textContent = `${filtered.length} document${filtered.length === 1 ? '' : 's'}`;
  document.querySelector('.pagination .current').textContent = filtered.length ? '1' : '0';
  body.querySelectorAll('.view-action').forEach(button => button.addEventListener('click', () => openDetails(button.dataset.code)));
  body.querySelectorAll('.print-action').forEach(button => button.addEventListener('click', () => printDocument(records.find(record => record.code === button.dataset.code))));
  body.querySelectorAll('.edit-action').forEach(button => button.addEventListener('click', () => { Promise.all([loadOffices(), loadDocumentTypes()]).then(() => editDocument(records.find(record => record.code === button.dataset.code))); }));
  body.querySelectorAll('.delete-action').forEach(button => button.addEventListener('click', () => deleteDocument(records.find(record => record.code === button.dataset.code))));
  document.getElementById('trackResult').hidden = true;
}
function updateToolbarActions() {
  const showDocumentActions = Boolean(sessionUser) && currentView === 'Documents' && !trackingMode && document.getElementById('managementView').hidden;
  document.getElementById('refreshBtn').hidden = !showDocumentActions;
  document.getElementById('newDocBtn').hidden = !showDocumentActions;
  document.getElementById('quickNew').hidden = !showDocumentActions;
}
function setTrackMode(enabled) {
  document.getElementById('trackPanel').hidden = !enabled;
  document.getElementById('tableControls').hidden = enabled;
  document.getElementById('tableWrap').hidden = enabled;
  document.getElementById('tableFooter').hidden = enabled;
  updateToolbarActions();
  if (enabled) {
    document.getElementById('barcodeInput').value = '';
    document.getElementById('trackScanMessage').textContent = 'Enter a document number to see its tracking status.';
    document.getElementById('trackScanMessage').hidden = false;
    document.getElementById('trackDetails').hidden = true;
    document.getElementById('barcodeInput').focus();
  }
}
function renderTrackResult() {
  const message = document.getElementById('trackScanMessage');
  const details = document.getElementById('trackDetails');
  message.hidden = false;
  if (!records.length) {
    const query = document.getElementById('barcodeInput').value.trim();
    message.textContent = query ? 'No document found. Check the number and try again.' : 'Enter a document number to see its tracking status.';
    details.hidden = true;
    return;
  }
  const record = records[0];
  message.textContent = '';
  message.hidden = true;
  details.hidden = false;
  const history = trackingHistory.map(item => {
    const eventAction = String(item.action || '');
    let title = eventAction;
    if (eventAction === 'Document created') title = 'Submitted';
    else if (eventAction.startsWith('Document received at ')) title = eventAction.slice('Document received at '.length) || 'Received';
    else if (eventAction.startsWith('Document received by administrator at ')) title = eventAction.slice('Document received by administrator at '.length) || 'Received';
    else if (eventAction.startsWith('Document forwarded to ')) title = `Forwarded to ${eventAction.slice('Document forwarded to '.length)}`;
    else if (eventAction === 'Document marked complete') title = 'Completed';
    else if (eventAction === 'Document updated') title = 'Updated';
    return { ...item, title };
  });
  const originOffice = record.origin_office || record.location || 'Unknown office';
  const currentOffice = record.location || record.target_office || originOffice;
  const currentTitle = record.module === 'Complete'
    ? `Document completed — originated from ${originOffice}`
    : record.module === 'Received'
      ? 'Document received at ' + currentOffice
      : record.module === 'Incoming'
        ? 'Document is on its way to ' + (record.target_office || 'the destination office')
        : 'Document is currently being processed.';
  const statusClass = record.module === 'Complete' ? 'is-complete' : record.module === 'Incoming' ? 'is-incoming' : 'is-processing';
  details.innerHTML = `<section class="track-document-summary"><span class="track-file-icon">▤</span><div><strong>${escapeHtml(record.title)}</strong><span>Doc No: ${escapeHtml(record.code)}</span><span>Origin office: ${escapeHtml(originOffice)}</span><span>Current office: ${escapeHtml(currentOffice)}</span><span>Prepared by: ${escapeHtml(record.requisitioner || '-')}</span><span>Date: ${escapeHtml(formatPrintDateTime(record.created_at))}</span></div></section><section class="track-status-section"><h3>Current Status</h3>${history.length ? `<ol class="track-timeline">${history.map((item, index) => `<li class="track-event ${index === history.length - 1 ? 'is-current' : 'is-done'}"><span class="track-event-marker">${index === history.length - 1 ? '<i></i>' : '✓'}</span><div class="track-event-content"><strong>${escapeHtml(item.title)}</strong><time>${escapeHtml(formatPrintDateTime(item.created_at))}</time><span>By: ${escapeHtml(item.actor || '-')}</span>${item.remark ? `<small>Remark: ${escapeHtml(item.remark)}</small>` : ''}</div></li>`).join('')}</ol>` : '<p class="track-no-history">No tracking activity has been recorded yet.</p>'}</section><div class="track-current-banner ${statusClass}"><span class="track-banner-check">${record.module === 'Complete' ? '✓' : '●'}</span><strong>${escapeHtml(currentTitle)}</strong></div>`;
}
function enableDraggableModals() {
  document.querySelectorAll('.modal').forEach(modal => {
    let offsetX = 0;
    let offsetY = 0;
    let dragState = null;
    modal.addEventListener('pointerdown', event => {
      const handle = event.target.closest('.eyebrow, h2');
      if (!handle || handle.parentElement !== modal || event.button !== 0) return;
      const rect = modal.getBoundingClientRect();
      dragState = { pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, left: rect.left, top: rect.top };
      handle.setPointerCapture(event.pointerId);
      handle.classList.add('is-dragging-modal');
    });
    modal.addEventListener('pointermove', event => {
      if (!dragState || dragState.pointerId !== event.pointerId) return;
      const rect = modal.getBoundingClientRect();
      const minLeft = 8;
      const minTop = 8;
      const maxLeft = Math.max(minLeft, window.innerWidth - rect.width - 8);
      const maxTop = Math.max(minTop, window.innerHeight - rect.height - 8);
      const left = Math.max(minLeft, Math.min(maxLeft, dragState.left + event.clientX - dragState.startX));
      const top = Math.max(minTop, Math.min(maxTop, dragState.top + event.clientY - dragState.startY));
      offsetX += left - rect.left;
      offsetY += top - rect.top;
      modal.style.transform = `translate(${offsetX}px, ${offsetY}px)`;
    });
    const stopDragging = event => {
      if (!dragState || dragState.pointerId !== event.pointerId) return;
      const handle = modal.querySelector('.is-dragging-modal');
      if (handle) {
        handle.classList.remove('is-dragging-modal');
        if (handle.hasPointerCapture(event.pointerId)) handle.releasePointerCapture(event.pointerId);
      }
      dragState = null;
    };
    modal.addEventListener('pointerup', stopDragging);
    modal.addEventListener('pointercancel', stopDragging);
  });
}
function showToast(message) { toast.textContent = message; toast.classList.add('show'); setTimeout(() => toast.classList.remove('show'), 2600); }
function openModal() { modalBackdrop.hidden = false; document.querySelector('[name="title"]').focus(); }
async function openNewDocumentModal() {
  await Promise.all([loadOffices(), loadDocumentTypes()]);
  openModal();
}
function closeModal() { modalBackdrop.hidden = true; editingId = null; document.getElementById('documentForm').reset(); document.getElementById('saveDocumentButton').textContent = 'Save document'; }
function editDocument(record) { editingId = record.id; document.querySelector('[name="type"]').value = record.type; document.querySelector('[name="targetOffice"]').value = record.target_office || ''; document.querySelector('[name="title"]').value = record.title; document.querySelector('[name="content"]').value = record.content; document.getElementById('saveDocumentButton').textContent = 'Update document'; modalBackdrop.hidden = false; document.querySelector('[name="title"]').focus(); }
function buildBarcodeSvg(code) {
  const value = String(code || '').replace(/\D/g, '');
  if (!value) return '<div style="text-align:center;color:#203340;">No barcode available</div>';
  const printRecord = records.find(record => String(record.code) === String(code));
  const createdAt = printRecord?.created_at;
  const createdLabel = formatPrintDateTime(createdAt).replace(/"/g, '&quot;');
  const creatorName = String(printRecord?.requisitioner || '-').replace(/"/g, '&quot;');
  return '<style>.barcode-wrap{display:none!important}.sheet footer{display:none!important}.signature-block{display:flex;gap:70px;margin-top:70px;padding-top:12px}.signature-block>div{flex:1;text-align:center}.signature-line{display:block;border-bottom:1px solid #203340;height:28px;margin-bottom:6px}.signature-block strong,.signature-block small{display:block;font-size:12px}.signature-block small{margin-top:4px;color:#647680}</style><script>(function(){var row=document.createElement("tr");row.innerHTML="<td>Date and time created</td><td>' + createdLabel + '</td>";document.querySelector(".sheet table").appendChild(row);var block=document.createElement("div");block.className="signature-block";block.innerHTML="<div><span class=\"signature-line\"></span><strong>Prepared by</strong><small>' + creatorName + '</small></div><div><span class=\"signature-line\"></span><strong>Approved by</strong><small>Signature over printed name</small></div>";document.querySelector(".sheet footer").before(block);})();<\/script>';
  const width = 2.4;
  let bars = '<rect width="100%" height="100%" fill="#ffffff"/><g fill="#000000">';
  let x = 12;
  for (let i = 0; i < value.length; i += 1) {
    const digit = Number(value.charAt(i));
    const barCount = Math.max(3, 7 + (digit % 4));
    for (let j = 0; j < barCount; j += 1) {
      const barHeight = 84 + ((j + digit) % 3) * 12;
      const barW = j % 2 === 0 ? width + (digit % 2) : width;
      bars += '<rect x="' + x + '" y="' + (120 - barHeight) + '" width="' + barW + '" height="' + barHeight + '"/>';
      x += barW + 1;
    }
    x += 2;
  }
  const totalWidth = x + 12;
  bars += '</g><text x="50%" y="112" text-anchor="middle" font-size="20" font-family="Barlow, sans-serif" fill="#203340">' + value + '</text>';
  return '<svg xmlns="http://www.w3.org/2000/svg" width="100%" height="120" viewBox="0 0 ' + totalWidth + ' 120" preserveAspectRatio="xMidYMid meet" role="img" aria-label="Barcode for ' + value + '" style="display:block;margin:0 auto;max-width:520px;height:auto;">' + bars + '</svg>';
}
function buildQrCodeDataUrl(code) {
  const value = String(code || '').trim();
  const bits = [];
  const appendBits = (number, count) => {
    for (let bit = count - 1; bit >= 0; bit -= 1) bits.push((number >>> bit) & 1);
  };
  const numeric = /^\d{1,41}$/.test(value);
  const alphanumericCharacters = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:';
  if (!numeric && (value.length < 1 || value.length > 25 || [...value].some(character => !alphanumericCharacters.includes(character)))) {
    throw new Error('The tracking number contains unsupported characters or is too long for its QR code.');
  }
  if (numeric) {
    appendBits(1, 4);
    appendBits(value.length, 10);
    for (let index = 0; index < value.length; index += 3) {
      const chunk = value.slice(index, index + 3);
      appendBits(Number(chunk), chunk.length === 3 ? 10 : chunk.length === 2 ? 7 : 4);
    }
  } else {
    appendBits(2, 4);
    appendBits(value.length, 9);
    for (let index = 0; index < value.length; index += 2) {
      const first = alphanumericCharacters.indexOf(value[index]);
      if (index + 1 < value.length) {
        appendBits(first * 45 + alphanumericCharacters.indexOf(value[index + 1]), 11);
      } else {
        appendBits(first, 6);
      }
    }
  }

  const dataCodewords = 19;
  const totalDataBits = dataCodewords * 8;
  for (let index = 0; index < Math.min(4, totalDataBits - bits.length); index += 1) bits.push(0);
  while (bits.length % 8) bits.push(0);
  const data = [];
  for (let index = 0; index < bits.length; index += 8) {
    data.push(bits.slice(index, index + 8).reduce((byte, bit) => (byte << 1) | bit, 0));
  }
  for (let pad = 0; data.length < dataCodewords; pad += 1) data.push(pad % 2 === 0 ? 0xec : 0x11);

  const multiply = (left, right) => {
    let product = 0;
    for (let bit = 7; bit >= 0; bit -= 1) {
      product = (product << 1) ^ ((product >>> 7) * 0x11d);
      product ^= ((right >>> bit) & 1) * left;
    }
    return product;
  };
  let generator = [1];
  for (let root = 0; root < 7; root += 1) {
    const next = Array(generator.length + 1).fill(0);
    generator.forEach((coefficient, index) => {
      next[index] ^= coefficient;
      next[index + 1] ^= multiply(coefficient, 1 << root);
    });
    generator = next;
  }
  const remainder = [...data, ...Array(7).fill(0)];
  for (let index = 0; index < data.length; index += 1) {
    const factor = remainder[index];
    if (factor) generator.forEach((coefficient, offset) => { remainder[index + offset] ^= multiply(coefficient, factor); });
  }
  const allCodewords = [...data, ...remainder.slice(data.length)];
  const size = 21;

  function createMatrix(mask) {
    const matrix = Array.from({ length: size }, () => Array(size).fill(null));
    const setFunction = (x, y, dark) => { matrix[y][x] = Boolean(dark); };
    const addFinder = (left, top) => {
      for (let dy = -1; dy <= 7; dy += 1) {
        for (let dx = -1; dx <= 7; dx += 1) {
          const x = left + dx;
          const y = top + dy;
          if (x < 0 || y < 0 || x >= size || y >= size) continue;
          const dark = dx >= 0 && dx <= 6 && dy >= 0 && dy <= 6 &&
            (dx === 0 || dx === 6 || dy === 0 || dy === 6 || (dx >= 2 && dx <= 4 && dy >= 2 && dy <= 4));
          setFunction(x, y, dark);
        }
      }
    };
    addFinder(0, 0);
    addFinder(size - 7, 0);
    addFinder(0, size - 7);
    for (let index = 8; index < size - 8; index += 1) {
      setFunction(index, 6, index % 2 === 0);
      setFunction(6, index, index % 2 === 0);
    }

    const formatData = (1 << 3) | mask;
    let formatRemainder = formatData << 10;
    for (let bit = 14; bit >= 10; bit -= 1) {
      if ((formatRemainder >>> bit) & 1) formatRemainder ^= 0x537 << (bit - 10);
    }
    const formatBits = ((formatData << 10) | formatRemainder) ^ 0x5412;
    const formatBit = index => ((formatBits >>> index) & 1) !== 0;
    for (let index = 0; index <= 5; index += 1) setFunction(8, index, formatBit(index));
    setFunction(8, 7, formatBit(6));
    setFunction(8, 8, formatBit(7));
    setFunction(7, 8, formatBit(8));
    for (let index = 9; index < 15; index += 1) setFunction(14 - index, 8, formatBit(index));
    for (let index = 0; index < 8; index += 1) setFunction(size - 1 - index, 8, formatBit(index));
    for (let index = 8; index < 15; index += 1) setFunction(8, size - 15 + index, formatBit(index));
    setFunction(8, size - 8, true);

    const codeBits = allCodewords.flatMap(byte => {
      const byteBits = [];
      appendByteBits(byte, byteBits);
      return byteBits;
    });
    let bitIndex = 0;
    for (let right = size - 1; right >= 1; right -= 2) {
      if (right === 6) right = 5;
      for (let vertical = 0; vertical < size; vertical += 1) {
        const y = ((right + 1) & 2) === 0 ? size - 1 - vertical : vertical;
        for (let offset = 0; offset < 2; offset += 1) {
          const x = right - offset;
          if (matrix[y][x] !== null) continue;
          const bit = bitIndex < codeBits.length ? codeBits[bitIndex] === 1 : false;
          bitIndex += 1;
          const product = x * y;
          const maskConditions = [
            (x + y) % 2 === 0,
            y % 2 === 0,
            x % 3 === 0,
            (x + y) % 3 === 0,
            (Math.floor(y / 2) + Math.floor(x / 3)) % 2 === 0,
            product % 2 + product % 3 === 0,
            (product % 2 + product % 3) % 2 === 0,
            ((x + y) % 2 + product % 3) % 2 === 0
          ];
          matrix[y][x] = bit !== maskConditions[mask];
        }
      }
    }
    return matrix;
  }
  function appendByteBits(byte, output) {
    for (let bit = 7; bit >= 0; bit -= 1) output.push((byte >>> bit) & 1);
  }
  function scoreMatrix(matrix) {
    let score = 0;
    for (let y = 0; y < size; y += 1) {
      for (let x = 0; x < size; x += 1) {
        const color = matrix[y][x];
        if (x < size - 1 && y < size - 1 && color === matrix[y][x + 1] && color === matrix[y + 1][x] && color === matrix[y + 1][x + 1]) score += 3;
      }
    }
    const scoreRuns = line => {
      let points = 0;
      let runColor = line[0];
      let runLength = 1;
      for (let index = 1; index <= line.length; index += 1) {
        if (index < line.length && line[index] === runColor) runLength += 1;
        else {
          if (runLength >= 5) points += 3 + runLength - 5;
          runColor = line[index];
          runLength = 1;
        }
      }
      const pattern = '10111010000';
      const reversePattern = '00001011101';
      const lineText = line.map(bit => bit ? '1' : '0').join('');
      for (let index = 0; index <= lineText.length - 11; index += 1) {
        const slice = lineText.slice(index, index + 11);
        if (slice === pattern || slice === reversePattern) points += 40;
      }
      return points;
    };
    for (let index = 0; index < size; index += 1) {
      score += scoreRuns(matrix[index]);
      score += scoreRuns(matrix.map(row => row[index]));
    }
    const darkCount = matrix.flat().filter(Boolean).length;
    score += Math.floor(Math.abs((darkCount * 100 / (size * size)) - 50) / 5) * 10;
    return score;
  }

  let bestMatrix = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = createMatrix(mask);
    const score = scoreMatrix(candidate);
    if (score < bestScore) {
      bestMatrix = candidate;
      bestScore = score;
    }
  }

  const quietZone = 4;
  const modules = [];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      if (bestMatrix[y][x]) modules.push(`M${x + quietZone},${y + quietZone}h1v1h-1z`);
    }
  }
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size + quietZone * 2} ${size + quietZone * 2}" shape-rendering="crispEdges"><rect width="100%" height="100%" fill="#fff"/><path d="${modules.join('')}" fill="#000"/></svg>`;
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
function formatPrintDateTime(value) {
  if (!value) return '-';
  const date = new Date(String(value).replace(' ', 'T'));
  return Number.isNaN(date.getTime()) ? value : new Intl.DateTimeFormat('en-US', { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}
function escapeHtml(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/\"/g, '&quot;').replace(/'/g, '&#039;');
}
async function printDocument(record) {
  const printWindow = window.open('', '_blank', 'width=980,height=980');
  if (!printWindow) {
    showToast('Please allow pop-ups to print this document.');
    return;
  }
  let history = [];
  try {
    const historyData = await api('documents&track=' + encodeURIComponent(record.code));
    history = historyData.history || [];
  } catch (error) {
    printWindow.close();
    showToast(`Could not load routing history for printing: ${error.message}`);
    return;
  }

  const code = escapeHtml(record.code || '');
  const subject = escapeHtml(record.title || '');
  const type = escapeHtml(record.type || '');
  const origin = escapeHtml(record.origin_office || record.location || '');
  const routedTo = escapeHtml(record.target_office || record.location || '');
  const action = escapeHtml(record.content || '');
  const preparedBy = escapeHtml(record.requisitioner || '');
  const issuedDate = escapeHtml(formatPrintDateTime(record.created_at) || '');
  const qrUrl = buildQrCodeDataUrl(record.code);
  let currentOffice = record.origin_office || record.location || '';
  const routeRows = history.map((item, index) => {
    const eventAction = String(item.action || '');
    let fromOffice = currentOffice;
    let toOffice = currentOffice;
    let actionTaken = eventAction;
    if (eventAction === 'Document created') {
      toOffice = record.target_office || currentOffice;
      actionTaken = 'Created';
    } else if (eventAction.startsWith('Document received at ')) {
      toOffice = eventAction.slice('Document received at '.length).trim() || currentOffice;
      actionTaken = 'Received';
    } else if (eventAction.startsWith('Document received by administrator at ')) {
      toOffice = eventAction.slice('Document received by administrator at '.length).trim() || currentOffice;
      actionTaken = 'Received';
    } else if (eventAction.startsWith('Document forwarded to ')) {
      toOffice = eventAction.slice('Document forwarded to '.length).trim() || currentOffice;
      actionTaken = 'Forwarded';
    } else if (eventAction === 'Document marked complete') {
      actionTaken = 'Completed';
    } else if (eventAction === 'Document updated') {
      actionTaken = 'Updated';
    }
    currentOffice = toOffice;
    const logDate = escapeHtml(item.created_at || '');
    const logFrom = escapeHtml(fromOffice);
    const logTo = escapeHtml(toOffice);
    const logAction = escapeHtml(actionTaken);
    const logRemark = escapeHtml(item.remark || (eventAction === 'Document created' ? 'Tracker created.' : ''));
    const signatureName = escapeHtml(item.actor || '');
    const signatureOffice = escapeHtml(item.actor_office || '');
    return `<tr><td>${index + 1}</td><td>${logDate}</td><td>${logFrom}</td><td>${logTo}</td><td>${logAction}</td><td>${logRemark}</td><td class="signature-cell">${signatureName}${signatureOffice ? `<br>${signatureOffice}` : ''}</td></tr>`;
  });
  const routingLogRows = routeRows.join('');

  printWindow.document.write(`<!DOCTYPE html><html><head><title>${subject}</title><link href="https://fonts.googleapis.com/css2?family=Barlow:wght@400;500;600;700;800&display=swap" rel="stylesheet"><style>
    @page { size: A4; margin: 8mm; }
    html, body { margin: 0; padding: 0; background: #fff; }
    body { font-family: 'Barlow', sans-serif; color: #1f3d3a; }
    .sheet { width: 100%; max-width: 760px; margin: 0 auto; box-sizing: border-box; }
    .page-header { text-align: center; padding: 10px 10px 8px; border-bottom: 2px solid #0b6f5d; background: linear-gradient(180deg, #fff 0%, #f4f9f7 100%); }
    .page-header img { display: block; width: 100%; max-width: 740px; margin: 0 auto 10px; }
    .agency { font-size: 13px; font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }
    .agency strong { display: block; font-size: 30px; letter-spacing: 0; text-transform: none; margin-top: 6px; }
    .agency-sub { font-size: 18px; font-style: italic; font-weight: 700; margin-top: 4px; }
    .info-wrap { display: flex; align-items: stretch; gap: 18px; margin-top: 12px; padding: 0 0 8px; }
    .meta { flex: 1; border: 1px solid #2f6e5a; border-radius: 4px; background: #eef6f3; overflow: hidden; }
    .meta-row { display: grid; grid-template-columns: 180px 1fr; border-bottom: 1px solid rgba(47,110,90,.45); }
    .meta-row:last-child { border-bottom: 0; }
    .meta-label { padding: 10px 12px; font-weight: 700; text-transform: uppercase; color: #1d5c50; background: rgba(255,255,255,.25); }
    .meta-value { padding: 10px 12px; font-weight: 700; background: rgba(255,255,255,.15); }
    .qr-box { width: 180px; min-width: 180px; border: 1px solid #2f6e5a; border-radius: 4px; background: #f7f8f8; display: flex; align-items: center; justify-content: center; flex-direction: column; padding: 10px; }
    .qr-box img { width: 120px; height: 120px; object-fit: contain; border: 3px solid #1e2d2f; border-radius: 6px; background: #fff; }
    .qr-box small { margin-top: 8px; font-size: 11px; letter-spacing: 0.12em; text-transform: uppercase; font-weight: 700; color: #2a4d4d; }
    .log-box { margin-top: 14px; border: 1px solid #2f6e5a; }
    .log-title { display: flex; align-items: center; gap: 14px; background: #e7f3ef; border-bottom: 1px solid #2f6e5a; }
    .log-title strong { padding: 8px 10px; background: #0a6f5d; color: #fff; font-size: 12px; letter-spacing: .08em; }
    .log-title span { color: #31564f; font-size: 10px; }
    .log-table { width: 100%; border-collapse: collapse; table-layout: fixed; }
    .log-table th { background: #0a6f5d; color: #fff; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; font-size: 9px; padding: 8px 5px; border-right: 1px solid rgba(255,255,255,.55); text-align: center; }
    .log-table td { padding: 7px 5px; border-right: 1px solid rgba(47,110,90,.45); border-top: 1px solid rgba(47,110,90,.45); font-size: 10px; vertical-align: top; overflow-wrap: anywhere; }
    .log-table td.signature-cell { font-size: 9px; text-align: center; vertical-align: middle; }
    .log-table th:last-child, .log-table td:last-child { border-right: none; }
    .log-table tbody tr { height: 36px; page-break-inside: avoid; }
    .log-table tbody tr:first-child { height: 44px; }
    .log-table th:nth-child(1), .log-table td:nth-child(1) { width: 4%; text-align: center; }
    .log-table th:nth-child(2), .log-table td:nth-child(2) { width: 14%; }
    .log-table th:nth-child(3), .log-table td:nth-child(3) { width: 14%; }
    .log-table th:nth-child(4), .log-table td:nth-child(4) { width: 14%; }
    .log-table th:nth-child(5), .log-table td:nth-child(5) { width: 12%; }
    .log-table th:nth-child(6), .log-table td:nth-child(6) { width: 25%; }
    .log-table th:nth-child(7), .log-table td:nth-child(7) { width: 17%; }
    .footer-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 18px; padding-top: 8px; border-top: 1px solid #d3d3a8; font-size: 12px; color: #48636a; }
    .footer-bar strong { font-size: 13px; }
    @media print { body { -webkit-print-color-adjust: exact; print-color-adjust: exact; } .sheet { max-width: none; } }
  </style></head><body><div class="sheet"><div class="page-header"><img src="Header.png" alt="DOH header"><div class="agency"><div><strong></strong></div><div class="agency-sub">Document Routing &amp; Action Slip</div></div></div><div class="info-wrap"><div class="meta"><div class="meta-row"><div class="meta-label">Tracking No:</div><div class="meta-value" style="font-size:22px;font-weight:800;letter-spacing:0.05em;">${code}</div></div><div class="meta-row"><div class="meta-label">Subject:</div><div class="meta-value">${subject}</div></div><div class="meta-row"><div class="meta-label">Type:</div><div class="meta-value">${type}</div></div><div class="meta-row"><div class="meta-label">Origin:</div><div class="meta-value">${origin}</div></div><div class="meta-row"><div class="meta-label">Routed to:</div><div class="meta-value">${routedTo}</div></div><div class="meta-row"><div class="meta-label">Action:</div><div class="meta-value">${action}</div></div><div class="meta-row"><div class="meta-label">Prepared:</div><div class="meta-value">${preparedBy}</div></div><div class="meta-row"><div class="meta-label">Issued:</div><div class="meta-value">${issuedDate}</div></div>  </div><div class="qr-box"><img src="${qrUrl}" alt="QR code verification"><small>Scan to verify</small></div></div><div class="log-box"><div class="log-title"><strong>ROUTING &amp; ACTION LOG</strong><span>Recorded movements are pre-filled · blank rows are for future hand-entry</span></div><table class="log-table"><thead><tr><th>#</th><th>Date &amp; Time</th><th>From Office</th><th>To Office</th><th>Action Taken</th><th>Comments / Remarks</th><th>Account User</th></tr></thead><tbody>${routingLogRows}</tbody></table></div><div class="footer-bar"><span>This slip must remain attached to the document throughout its routing.</span><strong>${code}</strong></div></div><script>window.onload = function(){ window.focus(); window.print(); };</script></body></html>`);  printWindow.document.close();
}
async function deleteDocument(record) { if (!window.confirm(`Delete "${record.title}"? This action cannot be undone.`)) return; try { const result = await api('delete_document', { method: 'POST', body: JSON.stringify({ id: record.id }) }); await loadRecords(); showToast(result.message); } catch (error) { showToast(error.message); } }
function openDetails(code) {
  const record = records.find(item => item.code === code);
  if (!record) return;
  openDetailsFromRecord(record);
}
async function openDetailsFromRecord(record) {
  if (!record) return;
  document.getElementById('detailTitle').textContent = record.title;
  const attachment = record.file_name ? `<div><span>Attachment</span><strong><a class="file-link" href="api.php?action=download&id=${record.id}" target="_blank" rel="noopener">${record.file_name}</a></strong></div>` : '<div><span>Attachment</span><strong>No attachment</strong></div>';

  let historyHtml = '';
  if (record.module !== 'Incoming' && record.module !== 'Received') {
    historyHtml = '<div class="detail-history"><span>Outgoing history</span><strong>No outgoing history yet.</strong></div>';
    try {
      const historyData = await api('documents&track=' + encodeURIComponent(record.code));
      const history = historyData.history || [];
      if (history.length) {
        historyHtml = `<div class="detail-history"><span>Tracking history</span>${history.map(item => `<b>${item.created_at} · ${item.action} (${item.actor})</b>${item.remark ? `<small>${item.action.startsWith('Document forwarded') ? 'Remark / comment' : 'Remark'}: ${escapeHtml(item.remark)}</small>` : ''}`).join('')}</div>`;
      }
    } catch (error) {
      historyHtml = '<div class="detail-history"><span>Outgoing history</span><strong>No outgoing history yet.</strong></div>';
    }
  }

  document.getElementById('detailList').innerHTML = `<div><span>Code</span><strong>${record.code}</strong></div><div><span>Type</span><strong>${record.type}</strong></div><div><span>Action</span><strong>${record.content}</strong></div><div><span>Destination office</span><strong>${record.target_office || record.location}</strong></div><div><span>Module</span><strong>${record.module}</strong></div><div><span>Location</span><strong>${record.location}</strong></div><div><span>Date and time created</span><strong>${formatPrintDateTime(record.created_at)}</strong></div>${attachment}${historyHtml}`;

  const receiveButton = document.getElementById('receiveButton');
  const canReceive = sessionUser?.role === 'administrator' || officesMatch(record.target_office, sessionUser?.office);
  receiveButton.hidden = !canReceive || record.module !== 'Incoming';
  const receiveRemarkField = document.getElementById('receiveRemarkField');
  receiveRemarkField.hidden = receiveButton.hidden;
  document.getElementById('receiveRemark').value = '';
  receiveButton.onclick = () => receiveDocument(record);

  const forwardControls = document.getElementById('forwardControls');
  const canForward = sessionUser?.role === 'administrator'
    || officesMatch(record.target_office, sessionUser?.office)
    || officesMatch(record.location, sessionUser?.office);
  forwardControls.hidden = !canForward || record.module !== 'Received';
  document.getElementById('forwardOffice').innerHTML = '<option value="">Select destination office</option>' + officeList.filter(office => office !== record.target_office).map(office => `<option value="${office}">${office}</option>`).join('');
  document.getElementById('forwardRemark').value = '';
  document.getElementById('forwardButton').onclick = () => forwardDocument(record);

  const completeButton = document.getElementById('completeButton');
  completeButton.hidden = !canForward || record.module !== 'Received';
  completeButton.onclick = () => completeDocument(record);

  document.getElementById('detailBackdrop').hidden = false;
}
async function receiveDocument(record) {
  const remark = document.getElementById('receiveRemark').value.trim();
  if (!remark) { showToast('Please type a receiving remark before receiving the document.'); document.getElementById('receiveRemark').focus(); return; }
  try {
    const result = await api('receive_document', { method: 'POST', body: JSON.stringify({ id: record.id, remark: remark.trim() }) });
    closeDetails();
    await loadRecords();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
async function forwardDocument(record) {
  const targetOffice = document.getElementById('forwardOffice').value;
  if (!targetOffice) { showToast('Please select a destination office.'); return; }
  const remark = document.getElementById('forwardRemark').value.trim();
  if (!window.confirm(`Forward this document to ${targetOffice}?`)) return;
  try {
    const result = await api('forward_document', { method: 'POST', body: JSON.stringify({ id: record.id, targetOffice, remark }) });
    closeDetails();
    await loadRecords();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
async function completeDocument(record) {
  if (!window.confirm('Mark this received document as complete?')) return;
  try {
    const result = await api('complete_document', { method: 'POST', body: JSON.stringify({ id: record.id }) });
    closeDetails();
    await loadRecords();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
function closeDetails() { document.getElementById('detailBackdrop').hidden = true; }
function updatePasswordUserCopy() {
  const copy = document.getElementById('passwordUserCopy');
  if (!copy) return;
  const fullName = sessionUser?.full_name || 'your account';
  copy.textContent = `Set a new password for ${fullName}.`;
}
function openPasswordModal() { updatePasswordUserCopy(); document.getElementById('passwordBackdrop').hidden = false; document.querySelector('[name="currentPassword"]').focus(); }
function closePasswordModal() { document.getElementById('passwordBackdrop').hidden = true; document.getElementById('passwordForm').reset(); }
function openManagementPage(page) {
  const views = {
    users: { form: 'userForm', title: 'User Administration', badge: 'Manage System Access & Roles', nav: 'userManagementBtn' },
    offices: { form: 'officeForm', title: 'Office Administration', badge: 'Manage System Offices', nav: 'officeManagementBtn' },
    documentTypes: { form: 'documentTypeForm', title: 'Document Type Administration', badge: 'Manage Document Types', nav: 'documentTypeManagementBtn' }
  };
  const view = views[page];
  if (!view) return;
  document.getElementById('managementView').hidden = false;
  document.querySelector('.page-heading').hidden = true;
  document.querySelector('.content-card').hidden = true;
  ['userForm', 'officeForm', 'documentTypeForm'].forEach(id => { document.getElementById(id).hidden = id !== view.form; });
  document.getElementById('managementPageTitle').textContent = view.title;
  document.getElementById('managementPageBadge').textContent = view.badge;
  document.querySelectorAll('.nav-item').forEach(item => item.classList.remove('active'));
  const navButton = document.getElementById(view.nav);
  if (navButton) navButton.classList.add('active');
  updateToolbarActions();
}
function closeManagementPage() {
  document.getElementById('managementView').hidden = true;
  document.querySelector('.page-heading').hidden = false;
  document.querySelector('.content-card').hidden = false;
  updateToolbarActions();
}
async function openUserModal() {
  openManagementPage('users');
  resetUserForm();
  await loadOffices();
  await loadUsers();
  document.getElementById('userSearch').focus();
}
function resetUserForm() {
  editingUserId = null;
  const form = document.getElementById('userForm');
  form.reset();
  document.querySelector('[name="username"]').disabled = false;
  document.querySelector('[name="password"]').required = true;
  document.getElementById('userEditor').hidden = true;
  document.getElementById('userFormTitle').textContent = 'Create office user';
  document.getElementById('userSaveButton').textContent = 'Create user';
}
function closeUserModal() { closeManagementPage(); resetUserForm(); }
async function openOfficeModal() {
  openManagementPage('offices');
  resetOfficeForm();
  await loadManagedOffices();
}
function resetOfficeForm() {
  editingOfficeId = null;
  document.getElementById('officeForm').reset();
  document.getElementById('officeEditor').hidden = true;
  document.getElementById('officeFormTitle').textContent = 'Add office';
  document.getElementById('officeSaveButton').textContent = 'Add office';
}
function closeOfficeModal() {
  closeManagementPage();
  resetOfficeForm();
}
async function loadManagedOffices() {
  try {
    const data = await api('manage_offices');
    managedOffices = data.offices;
    renderOffices();
  } catch (error) { showToast(error.message); }
}
function renderOffices() {
  const officeListElement = document.getElementById('officeList');
  if (!managedOffices.length) {
    officeListElement.innerHTML = '<div class="user-empty">No offices have been added.</div>';
    return;
  }
  officeListElement.innerHTML = `<table class="user-table"><thead><tr><th>Office name</th><th>Assigned users</th><th>Actions</th></tr></thead><tbody>${managedOffices.map(office => `<tr><td>${escapeHtml(office.name)}</td><td>${Number(office.user_count)}</td><td class="user-actions"><button type="button" class="user-edit-btn" title="Edit office" aria-label="Edit ${escapeHtml(office.name)}" data-office-id="${office.id}"><i data-lucide="pencil"></i></button><button type="button" class="user-delete-btn" title="Delete office" aria-label="Delete ${escapeHtml(office.name)}" data-office-id="${office.id}"><i data-lucide="trash-2"></i></button></td></tr>`).join('')}</tbody></table>`;
  officeListElement.querySelectorAll('.user-edit-btn').forEach(button => button.addEventListener('click', () => {
    const office = managedOffices.find(item => String(item.id) === button.dataset.officeId);
    if (office) editOffice(office);
  }));
  officeListElement.querySelectorAll('.user-delete-btn').forEach(button => button.addEventListener('click', () => {
    const office = managedOffices.find(item => String(item.id) === button.dataset.officeId);
    if (office) deleteOffice(office);
  }));
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
}
function showOfficeEditor() {
  resetOfficeForm();
  document.getElementById('officeEditor').hidden = false;
  document.querySelector('[name="officeName"]').focus();
}
function editOffice(office) {
  editingOfficeId = Number(office.id);
  document.getElementById('officeEditor').hidden = false;
  document.querySelector('[name="officeName"]').value = office.name;
  document.getElementById('officeFormTitle').textContent = `Edit ${office.name}`;
  document.getElementById('officeSaveButton').textContent = 'Update office';
  document.querySelector('[name="officeName"]').focus();
}
async function deleteOffice(office) {
  if (!window.confirm(`Delete office "${office.name}"?`)) return;
  try {
    const result = await api('delete_office', { method: 'POST', body: JSON.stringify({ id: office.id }) });
    await loadManagedOffices();
    await loadOffices();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
async function openDocumentTypeModal() {
  openManagementPage('documentTypes');
  resetDocumentTypeForm();
  await loadDocumentTypes();
}
function resetDocumentTypeForm() {
  editingDocumentTypeId = null;
  document.getElementById('documentTypeForm').reset();
  document.getElementById('documentTypeEditor').hidden = true;
  document.getElementById('documentTypeEditor').querySelector('h3').textContent = 'Add document type';
  document.getElementById('documentTypeSaveButton').textContent = 'Add type';
}
function closeDocumentTypeModal() {
  closeManagementPage();
  resetDocumentTypeForm();
}
function showDocumentTypeEditor() {
  resetDocumentTypeForm();
  document.getElementById('documentTypeEditor').hidden = false;
  document.querySelector('[name="documentTypeName"]').focus();
}
function editDocumentType(type) {
  editingDocumentTypeId = Number(type.id);
  document.getElementById('documentTypeEditor').hidden = false;
  document.getElementById('documentTypeEditor').querySelector('h3').textContent = `Edit ${type.name}`;
  document.getElementById('documentTypeSaveButton').textContent = 'Update type';
  document.querySelector('[name="documentTypeName"]').value = type.name;
  document.querySelector('[name="documentTypeName"]').focus();
}
async function deleteDocumentType(type) {
  if (!window.confirm(`Delete document type "${type.name}"?`)) return;
  try {
    const result = await api('delete_document_type', { method: 'POST', body: JSON.stringify({ id: type.id }) });
    await loadDocumentTypes();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
async function loadUsers() {
  try {
    const data = await api('users');
    managedUsers = data.users;
    renderUsers();
  } catch (error) { showToast(error.message); }
}
function renderUsers() {
  const search = document.getElementById('userSearch').value.trim().toLowerCase();
  const role = document.getElementById('userRoleFilter').value;
  const filtered = managedUsers.filter(user => {
    const matchesSearch = [user.full_name, user.username, user.office].some(value => String(value || '').toLowerCase().includes(search));
    return matchesSearch && (!role || user.role === role);
  });
  const pageCount = Math.max(1, Math.ceil(filtered.length / userPageSize));
  userPage = Math.min(userPage, pageCount);
  const start = (userPage - 1) * userPageSize;
  const pageUsers = filtered.slice(start, start + userPageSize);
  const userList = document.getElementById('userList');
  if (!pageUsers.length) {
    userList.innerHTML = '<div class="user-empty">No users match your search.</div>';
  } else {
    userList.innerHTML = `<table class="user-table"><thead><tr><th>Full name</th><th>Username</th><th>Office</th><th>Role</th><th>Joined date</th><th>Actions</th></tr></thead><tbody>${pageUsers.map(user => {
      const initials = String(user.full_name || '?').trim().split(/\s+/).slice(0, 2).map(name => name[0]).join('').toUpperCase();
      const roleName = user.role === 'administrator' ? 'Administrator' : 'Office User';
      return `<tr><td><span class="user-name-cell"><span class="user-avatar">${escapeHtml(initials)}</span><strong>${escapeHtml(user.full_name)}</strong></span></td><td>${escapeHtml(user.username)}</td><td>${escapeHtml(user.office)}</td><td><span class="user-role-badge ${user.role === 'administrator' ? 'is-admin' : ''}">${roleName}</span></td><td>${escapeHtml(formatPrintDateTime(user.created_at))}</td><td class="user-actions"><button type="button" class="user-edit-btn" title="Edit user" aria-label="Edit ${escapeHtml(user.full_name)}" data-user-id="${user.id}"><i data-lucide="pencil"></i></button><button type="button" class="user-delete-btn" title="Delete user" aria-label="Delete ${escapeHtml(user.full_name)}" data-user-id="${user.id}"><i data-lucide="trash-2"></i></button></td></tr>`;
    }).join('')}</tbody></table>`;
    userList.querySelectorAll('.user-edit-btn').forEach(button => button.addEventListener('click', () => {
      const user = managedUsers.find(item => String(item.id) === button.dataset.userId);
      if (user) editUser(user);
    }));
    userList.querySelectorAll('.user-delete-btn').forEach(button => button.addEventListener('click', () => {
      const user = managedUsers.find(item => String(item.id) === button.dataset.userId);
      if (user) deleteUser(user);
    }));
  }
  const summaryStart = filtered.length ? start + 1 : 0;
  const summaryEnd = Math.min(start + userPageSize, filtered.length);
  document.getElementById('userResultSummary').textContent = `Showing ${summaryStart}-${summaryEnd} of ${filtered.length} users`;
  const pagination = document.getElementById('userPagination');
  pagination.innerHTML = `<label>Rows per page<select id="userPageSize"><option value="10"${userPageSize === 10 ? ' selected' : ''}>10</option><option value="25"${userPageSize === 25 ? ' selected' : ''}>25</option><option value="50"${userPageSize === 50 ? ' selected' : ''}>50</option></select></label><button type="button" aria-label="Previous page" ${userPage <= 1 ? 'disabled' : ''}>‹</button><span>Page ${userPage} of ${pageCount}</span><button type="button" aria-label="Next page" ${userPage >= pageCount ? 'disabled' : ''}>›</button>`;
  pagination.querySelector('#userPageSize').addEventListener('change', event => { userPageSize = Number(event.target.value); userPage = 1; renderUsers(); });
  const pageButtons = pagination.querySelectorAll('button');
  pageButtons[0].addEventListener('click', () => { userPage -= 1; renderUsers(); });
  pageButtons[1].addEventListener('click', () => { userPage += 1; renderUsers(); });
  if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
}
function showUserEditor() {
  resetUserForm();
  document.getElementById('userEditor').hidden = false;
  document.querySelector('[name="fullName"]').focus();
}
function editUser(user) {
  editingUserId = user.id;
  document.getElementById('userEditor').hidden = false;
  document.querySelector('[name="fullName"]').value = user.full_name;
  document.querySelector('[name="username"]').value = user.username;
  document.querySelector('[name="username"]').disabled = true;
  document.querySelector('[name="office"]').value = user.office;
  document.querySelector('[name="role"]').value = user.role;
  document.querySelector('[name="password"]').value = '';
  document.querySelector('[name="password"]').required = false;
  document.getElementById('userFormTitle').textContent = `Edit ${user.full_name}`;
  document.getElementById('userSaveButton').textContent = 'Update user';
  document.querySelector('[name="fullName"]').focus();
}
async function deleteUser(user) {
  if (!window.confirm(`Delete user "${user.full_name}"? This action cannot be undone.`)) return;
  try {
    const result = await api('delete_user', { method: 'POST', body: JSON.stringify({ id: user.id }) });
    if (editingUserId === user.id) resetUserForm();
    await loadUsers();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
}
function showLogin(message = '') { if (idleLogoutTimer) clearTimeout(idleLogoutTimer); idleLogoutTimer = null; sessionUser = null; if (chatRefreshTimer) clearInterval(chatRefreshTimer); chatRefreshTimer = null; lastChatUnreadCount = null; document.getElementById('chatPanel').hidden = true; document.getElementById('chatLauncher').hidden = true; document.querySelector('.app-shell').hidden = true; const loginForm = document.getElementById('loginForm'); loginForm.reset(); const errorBox = document.getElementById('loginError'); errorBox.textContent = message; errorBox.hidden = !message; document.getElementById('loginPassword').value = ''; document.querySelector('[name="username"]').value = ''; document.getElementById('loginScreen').hidden = false; setTimeout(() => { document.querySelector('[name="username"]').value = ''; document.getElementById('loginPassword').value = ''; }, 100); document.querySelector('[name="username"]').focus(); }
async function logout(message = '') { if (typeof message !== 'string') message = ''; try { await api('logout', { method: 'POST' }); } catch (error) { showToast(error.message); } sessionUser = null; showLogin(message); }
function updateProfileAvatar() { const avatar = document.getElementById('profileAvatar'); const fullName = sessionUser?.full_name || 'Office User'; avatar.replaceChildren(); if (sessionUser?.profile_picture_path) { const image = document.createElement('img'); image.src = `${sessionUser.profile_picture_path}?v=${Date.now()}`; image.alt = `${fullName} profile picture`; avatar.appendChild(image); } else { avatar.textContent = fullName.split(/\s+/).map(name => name[0]).slice(0, 2).join('').toUpperCase(); } }
function getCropMetrics() { const zoom = Number(document.getElementById('cropZoom').value); const cropSize = Math.min(cropImage.naturalWidth, cropImage.naturalHeight) / zoom; return { cropSize, maxOffsetX: (cropImage.naturalWidth - cropSize) / 2, maxOffsetY: (cropImage.naturalHeight - cropSize) / 2 }; }
function clampCropOffsets() { const { maxOffsetX, maxOffsetY } = getCropMetrics(); cropOffsetX = Math.max(-maxOffsetX, Math.min(maxOffsetX, cropOffsetX)); cropOffsetY = Math.max(-maxOffsetY, Math.min(maxOffsetY, cropOffsetY)); }
function drawCropPreview() { if (!cropImage) return; const canvas = document.getElementById('cropCanvas'); const context = canvas.getContext('2d'); const { cropSize } = getCropMetrics(); clampCropOffsets(); const sourceX = (cropImage.naturalWidth - cropSize) / 2 + cropOffsetX; const sourceY = (cropImage.naturalHeight - cropSize) / 2 + cropOffsetY; context.imageSmoothingEnabled = true; context.imageSmoothingQuality = 'high'; context.clearRect(0, 0, canvas.width, canvas.height); context.drawImage(cropImage, sourceX, sourceY, cropSize, cropSize, 0, 0, canvas.width, canvas.height); }
function closeCropModal() { document.getElementById('cropBackdrop').hidden = true; cropImage = null; cropOffsetX = 0; cropOffsetY = 0; document.getElementById('cropZoom').value = '1'; }
function openCropModal(file) { cropFileName = file.name || 'profile-picture.png'; const reader = new FileReader(); reader.onload = () => { cropImage = new Image(); cropImage.onload = () => { document.getElementById('cropZoom').value = '1'; cropOffsetX = 0; cropOffsetY = 0; drawCropPreview(); document.getElementById('cropBackdrop').hidden = false; }; cropImage.src = reader.result; }; reader.readAsDataURL(file); }
async function uploadCroppedPicture() { const canvas = document.getElementById('cropCanvas'); canvas.toBlob(async blob => { if (!blob) { showToast('The picture could not be prepared.'); return; } const data = new FormData(); data.append('profilePicture', blob, cropFileName.replace(/\.[^.]+$/, '') + '.png'); try { const result = await api('profile_picture', { method: 'POST', body: data }); sessionUser.profile_picture_path = result.profile_picture_path; updateProfileAvatar(); closeCropModal(); showToast(result.message); } catch (error) { showToast(error.message); } }, 'image/png', 0.92); }
function applyUser(user) { sessionUser = user; lastUserActivity = Date.now(); const isAdmin = user.role === 'administrator'; document.getElementById('chatLauncher').hidden = false; if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } }); document.querySelector('.profile strong').textContent = user.full_name; document.getElementById('userOffice').textContent = `${user.office} · ${isAdmin ? 'Administrator' : 'Office User'}`; document.getElementById('dashboardLabel').textContent = isAdmin ? 'Administrator Dashboard' : `${user.office} Dashboard`; const logsNav = document.querySelector('[data-view="Logs"]'); if (logsNav) logsNav.hidden = !isAdmin; ['userManagementBtn', 'officeManagementBtn', 'documentTypeManagementBtn'].forEach(id => { const button = document.getElementById(id); if (button) button.remove(); }); if (isAdmin) { const settingsLabel = document.querySelector('.settings-label'); const userButton = document.createElement('button'); userButton.className = 'nav-item'; userButton.id = 'userManagementBtn'; userButton.innerHTML = '<span class="nav-icon">☰</span>Manage Users'; userButton.addEventListener('click', openUserModal); const officeButton = document.createElement('button'); officeButton.className = 'nav-item'; officeButton.id = 'officeManagementBtn'; officeButton.innerHTML = '<span class="nav-icon">▦</span>Manage Offices'; officeButton.addEventListener('click', openOfficeModal); const documentTypeButton = document.createElement('button'); documentTypeButton.className = 'nav-item'; documentTypeButton.id = 'documentTypeManagementBtn'; documentTypeButton.innerHTML = '<span class="nav-icon">▤</span>Manage Document Types'; documentTypeButton.addEventListener('click', openDocumentTypeModal); if (settingsLabel) { settingsLabel.insertAdjacentElement('afterend', userButton); userButton.insertAdjacentElement('afterend', officeButton); officeButton.insertAdjacentElement('afterend', documentTypeButton); } } updateProfileAvatar(); updateToolbarActions(); updatePasswordUserCopy(); startChatNotifications(); resetIdleTimer(); }
document.getElementById('passwordToggle').addEventListener('click', () => { const password = document.getElementById('loginPassword'); const showing = password.type === 'text'; password.type = showing ? 'password' : 'text'; document.getElementById('passwordToggle').setAttribute('aria-label', showing ? 'Show password' : 'Hide password'); document.getElementById('passwordToggle').setAttribute('title', showing ? 'Show password' : 'Hide password'); document.getElementById('passwordToggle').innerHTML = `<i data-lucide="${showing ? 'eye' : 'eye-off'}"></i>`; if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } }); });

document.getElementById('dateStamp').textContent = new Intl.DateTimeFormat('en-US', { dateStyle: 'medium' }).format(new Date());
searchInput.addEventListener('input', loadRecords);
monthFilter.addEventListener('change', loadRecords);
timeFilter.addEventListener('change', loadRecords);
document.getElementById('pageSize').addEventListener('change', renderRecords);
document.querySelectorAll('th[data-sort]').forEach(header => header.addEventListener('click', () => { sortDirection = sortKey === header.dataset.sort ? sortDirection * -1 : 1; sortKey = header.dataset.sort; renderRecords(); }));
document.getElementById('refreshBtn').addEventListener('click', () => { loadRecords(); showToast('Records refreshed'); });
document.getElementById('focusSearch').addEventListener('click', () => searchInput.focus());
document.getElementById('newDocBtn').addEventListener('click', openNewDocumentModal);
document.getElementById('quickNew').addEventListener('click', openNewDocumentModal);
document.getElementById('closeModal').addEventListener('click', closeModal);
document.getElementById('cancelModal').addEventListener('click', closeModal);
modalBackdrop.addEventListener('click', event => { if (event.target === modalBackdrop) closeModal(); });
document.getElementById('documentForm').addEventListener('submit', async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const saveButton = document.getElementById('saveDocumentButton');
  saveButton.disabled = true;
  try {
    const data = new FormData(form);
    const requisitioner = sessionUser?.full_name || 'Office User';
    let result;
    if (editingId) {
      data.append('id', editingId);
      data.append('requisitioner', requisitioner);
      result = await api('update_document', { method: 'POST', body: JSON.stringify(Object.fromEntries(data)) });
    } else {
      data.append('requisitioner', requisitioner);
      result = await api('create_document', { method: 'POST', body: data });
    }
    closeModal();
    showToast(result.message || (editingId ? 'Document updated successfully.' : 'Document added successfully.'));
    await loadRecords();
  } catch (error) {
    showToast(error.message || 'The document could not be saved.');
  } finally {
    saveButton.disabled = false;
    if (modalBackdrop.hidden) saveButton.textContent = 'Save document';
  }
});
enableDraggableModals();
document.querySelectorAll('.nav-item[data-view]').forEach(item => item.addEventListener('click', () => {
  closeManagementPage();
  document.querySelectorAll('.nav-item').forEach(nav => nav.classList.remove('active'));
  item.classList.add('active');
  trackingMode = item.dataset.view === 'Track';
  currentView = trackingMode ? 'Documents' : item.dataset.view;
  document.getElementById('pageTitle').textContent = trackingMode ? 'Track Document' : currentView;
  searchInput.placeholder = trackingMode ? 'Enter exact document ID...' : currentView === 'Logs' ? 'Search logs...' : 'Search records...';
  searchInput.value = '';
  setTrackMode(trackingMode);
  updateToolbarActions();
  if (item.dataset.view === 'Documents') openNewDocumentModal();
  loadRecords();
  if (trackingMode) document.getElementById('barcodeInput').focus();
}));
document.getElementById('chatLauncher').addEventListener('click', openChatWidget);
document.getElementById('closeChatButton').addEventListener('click', closeChatWidget);
document.getElementById('chatSearch').addEventListener('input', renderChatContacts);
document.getElementById('chatSearch').addEventListener('search', renderChatContacts);
document.getElementById('trackSearchForm').addEventListener('submit', event => { event.preventDefault(); clearTimeout(trackSearchTimer); loadRecords(); });
document.getElementById('barcodeInput').addEventListener('input', () => { clearTimeout(trackSearchTimer); trackSearchTimer = setTimeout(loadRecords, 350); });
document.getElementById('chatForm').addEventListener('submit', async event => {
  event.preventDefault();
  const messageInput = document.getElementById('chatMessageInput');
  const sendButton = document.getElementById('sendChatButton');
  if (!selectedChatUserId || !messageInput.value.trim()) return;
  sendButton.disabled = true;
  try {
    const result = await api('send_chat_message', { method: 'POST', body: JSON.stringify({ user_id: selectedChatUserId, message: messageInput.value }) });
    messageInput.value = '';
    await loadChatContacts();
    showToast(result.message);
  } catch (error) {
    showToast(error.message);
  } finally {
    sendButton.disabled = !selectedChatUserId;
  }
});
document.getElementById('chatMessageInput').addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    document.getElementById('chatForm').requestSubmit();
  }
});
document.getElementById('menuBtn').addEventListener('click', () => document.body.classList.toggle('sidebar-collapsed'));
document.getElementById('changePasswordBtn').addEventListener('click', openPasswordModal);
document.getElementById('profileAvatar').addEventListener('click', () => document.getElementById('profilePictureInput').click());
document.getElementById('profilePictureInput').addEventListener('change', event => { const file = event.target.files[0]; if (file) openCropModal(file); event.target.value = ''; });
document.getElementById('cropZoom').addEventListener('input', drawCropPreview);
document.getElementById('cropCanvas').addEventListener('pointerdown', event => { if (!cropImage) return; const canvas = event.currentTarget; canvas.setPointerCapture(event.pointerId); cropDragStart = { x: event.clientX, y: event.clientY, offsetX: cropOffsetX, offsetY: cropOffsetY }; canvas.classList.add('is-dragging'); });
document.getElementById('cropCanvas').addEventListener('pointermove', event => { if (!cropDragStart || !cropImage) return; const { cropSize } = getCropMetrics(); const rect = event.currentTarget.getBoundingClientRect(); cropOffsetX = cropDragStart.offsetX - (event.clientX - cropDragStart.x) * cropSize / rect.width; cropOffsetY = cropDragStart.offsetY - (event.clientY - cropDragStart.y) * cropSize / rect.height; drawCropPreview(); });
document.getElementById('cropCanvas').addEventListener('pointerup', event => { cropDragStart = null; event.currentTarget.releasePointerCapture(event.pointerId); event.currentTarget.classList.remove('is-dragging'); });
document.getElementById('cropCanvas').addEventListener('pointercancel', event => { cropDragStart = null; event.currentTarget.classList.remove('is-dragging'); });
document.getElementById('saveCrop').addEventListener('click', uploadCroppedPicture);
document.getElementById('closeCropModal').addEventListener('click', closeCropModal);
document.getElementById('cancelCrop').addEventListener('click', closeCropModal);
document.getElementById('cropBackdrop').addEventListener('click', event => { if (event.target.id === 'cropBackdrop') closeCropModal(); });
document.getElementById('closePasswordModal').addEventListener('click', closePasswordModal);
document.getElementById('cancelPassword').addEventListener('click', closePasswordModal);
const userManagementButton = document.getElementById('userManagementBtn');
if (userManagementButton) { userManagementButton.addEventListener('click', openUserModal); }
document.getElementById('cancelUserEditor').addEventListener('click', resetUserForm);
document.getElementById('addUserButton').addEventListener('click', showUserEditor);
document.getElementById('userSearch').addEventListener('input', () => { userPage = 1; renderUsers(); });
document.getElementById('userRoleFilter').addEventListener('change', () => { userPage = 1; renderUsers(); });
document.getElementById('userForm').addEventListener('submit', async event => { event.preventDefault(); if (document.getElementById('userEditor').hidden) return; const data = Object.fromEntries(new FormData(event.target)); try { const result = await api(editingUserId ? 'update_user' : 'create_user', { method: 'POST', body: JSON.stringify(editingUserId ? { ...data, id: editingUserId } : data) }); resetUserForm(); await loadUsers(); showToast(result.message); } catch (error) { showToast(error.message); } });
document.getElementById('cancelOfficeEditor').addEventListener('click', resetOfficeForm);
document.getElementById('addOfficeButton').addEventListener('click', showOfficeEditor);
document.getElementById('officeForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (document.getElementById('officeEditor').hidden) return;
  const name = document.querySelector('[name="officeName"]').value.trim();
  try {
    const result = await api(editingOfficeId ? 'update_office' : 'create_office', {
      method: 'POST',
      body: JSON.stringify(editingOfficeId ? { id: editingOfficeId, name } : { name })
    });
    if (result.old_name && officesMatch(sessionUser.office, result.old_name)) {
      sessionUser.office = result.name;
      document.getElementById('userOffice').textContent = `${result.name} · ${sessionUser.role === 'administrator' ? 'Administrator' : 'Office User'}`;
      if (sessionUser.role !== 'administrator') document.getElementById('dashboardLabel').textContent = `${result.name} Dashboard`;
    }
    resetOfficeForm();
    await loadManagedOffices();
    await loadOffices();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
});
document.getElementById('cancelDocumentTypeEditor').addEventListener('click', resetDocumentTypeForm);
document.getElementById('addDocumentTypeButton').addEventListener('click', showDocumentTypeEditor);
document.getElementById('documentTypeForm').addEventListener('submit', async event => {
  event.preventDefault();
  if (document.getElementById('documentTypeEditor').hidden) return;
  const name = document.querySelector('[name="documentTypeName"]').value.trim();
  try {
    const result = await api(editingDocumentTypeId ? 'update_document_type' : 'create_document_type', {
      method: 'POST',
      body: JSON.stringify(editingDocumentTypeId ? { id: editingDocumentTypeId, name } : { name })
    });
    resetDocumentTypeForm();
    await loadDocumentTypes();
    showToast(result.message);
  } catch (error) { showToast(error.message); }
});
document.getElementById('passwordForm').addEventListener('submit', async event => { event.preventDefault(); const data = new FormData(event.target); try { const result = await api('change_password', { method: 'POST', body: JSON.stringify(Object.fromEntries(data)) }); closePasswordModal(); showToast(result.message); } catch (error) { showToast(error.message); } });
document.getElementById('closeDetailModal').addEventListener('click', closeDetails);
document.getElementById('closeDetailButton').addEventListener('click', closeDetails);
document.getElementById('detailBackdrop').addEventListener('click', event => { if (event.target.id === 'detailBackdrop') closeDetails(); });
document.getElementById('logoutBtn').addEventListener('click', logout);
document.getElementById('quickLogout').addEventListener('click', logout);
document.getElementById('quickArchive').addEventListener('click', () => { trackingMode = false; currentView = 'Complete'; document.getElementById('pageTitle').textContent = 'Complete'; setTrackMode(false); loadRecords(); showToast('Showing archived and completed records'); });
document.getElementById('quickKeys').addEventListener('click', openPasswordModal);
document.getElementById('loginForm').addEventListener('submit', async event => { event.preventDefault(); const errorBox = document.getElementById('loginError'); errorBox.hidden = true; const data = new FormData(event.target); try { const result = await api('login', { method: 'POST', body: JSON.stringify(Object.fromEntries(data)) }); applyUser(result.user); document.getElementById('loginScreen').hidden = true; document.querySelector('.app-shell').hidden = false; loadOffices(); await loadRecords(); showToast(`Welcome back, ${sessionUser.full_name}`); } catch (error) { errorBox.textContent = error.message === 'Too many failed attempts. Please try again in 5 minutes.' ? error.message : 'Wrong username or password.'; errorBox.hidden = false; document.getElementById('loginPassword').focus(); } });
if (window.lucide) lucide.createIcons({ attrs: { 'stroke-width': 2 } });
api('session').then(result => {
  const verifyCode = getVerificationCodeFromUrl();
  if (verifyCode) {
    document.querySelector('.app-shell').hidden = false;
    document.getElementById('loginScreen').hidden = true;
    trackingMode = true;
    currentView = 'Documents';
    document.getElementById('pageTitle').textContent = 'Track Document';
    document.getElementById('barcodeInput').value = verifyCode;
    setTrackMode(true);
    loadRecords();
    return;
  }
  if (result.authenticated) { applyUser(result.user); loadOffices(); loadRecords(); } else showLogin(result.message || '');
}).catch(error => { showLogin(); showToast(error.message); });
