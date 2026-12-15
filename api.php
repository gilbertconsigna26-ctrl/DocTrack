<?php
ini_set('session.use_strict_mode', '1');
session_set_cookie_params(0, '/', '', !empty($_SERVER['HTTPS']) && $_SERVER['HTTPS'] !== 'off', true);
session_start();
require __DIR__ . '/config.php';
header('Content-Type: application/json; charset=utf-8');
define('SESSION_IDLE_TIMEOUT', 900);

function respond($data, $status = 200)
{
    http_response_code($status);
    echo json_encode($data, JSON_UNESCAPED_UNICODE);
    exit;
}
function expire_idle_session()
{
    if (empty($_SESSION['user'])) {
        return false;
    }

    if (isset($_SERVER['HTTP_X_USER_ACTIVITY']) && $_SERVER['HTTP_X_USER_ACTIVITY'] === '1') {
        $_SESSION['last_activity'] = time();
        return false;
    }

    $lastActivity = isset($_SESSION['last_activity']) ? (int)$_SESSION['last_activity'] : time();
    if (time() - $lastActivity >= SESSION_IDLE_TIMEOUT) {
        $_SESSION = [];
        session_destroy();
        return true;
    }
    return false;
}
function input()
{
    $contentType = isset($_SERVER['CONTENT_TYPE']) ? strtolower((string)$_SERVER['CONTENT_TYPE']) : '';
    if (strpos($contentType, 'application/json') !== 0) {
        return $_POST;
    }
    $raw = file_get_contents('php://input');
    $data = json_decode($raw, true);
    if (!is_array($data)) {
        respond(['ok' => false, 'message' => 'The request contains invalid JSON.'], 400);
    }
    return $data;
}
function require_login()
{
    if (empty($_SESSION['user'])) {
        respond(['ok' => false, 'message' => 'Authentication required.'], 401);
    }
    return $_SESSION['user'];
}
function require_admin($user)
{
    if ((isset($user['role']) ? $user['role'] : '') !== 'administrator') {
        respond(['ok' => false, 'message' => 'Administrator access is required.'], 403);
    }
}
function office_is_active($pdo, $office)
{
    $statement = $pdo->prepare('SELECT COUNT(*) FROM offices WHERE name = ? AND is_active = 1');
    $statement->execute([trim((string)$office)]);
    return (int)$statement->fetchColumn() > 0;
}
function document_type_exists($pdo, $documentType)
{
    $statement = $pdo->prepare('SELECT COUNT(*) FROM document_types WHERE name = ?');
    $statement->execute([trim((string)$documentType)]);
    return (int)$statement->fetchColumn() > 0;
}
function loginKey($username)
{
    return hash('sha256', strtolower(trim($username)) . '|' . (isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : 'unknown'));
}
function loginIsBlocked($pdo, $key)
{
    $statement = $pdo->prepare('SELECT blocked_until FROM login_attempts WHERE attempt_key = ? LIMIT 1');
    $statement->execute([$key]);
    $blockedUntil = $statement->fetchColumn();
    if (!$blockedUntil) {
        return false;
    }
    if (strtotime((string)$blockedUntil) <= time()) {
        $clearStatement = $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?');
        $clearStatement->execute([$key]);
        return false;
    }
    return true;
}
function recordFailedLogin($pdo, $key)
{
    $statement = $pdo->prepare('SELECT attempts, blocked_until FROM login_attempts WHERE attempt_key = ? LIMIT 1');
    $statement->execute([$key]);
    $row = $statement->fetch();

    if ($row && $row['blocked_until'] && strtotime((string)$row['blocked_until']) <= time()) {
        $clearStatement = $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?');
        $clearStatement->execute([$key]);
        $row = false;
    }

    $attempts = $row ? (int)$row['attempts'] + 1 : 1;
    $blockedUntil = $attempts >= 5 ? date('Y-m-d H:i:s', time() + 300) : null;
    $saveStatement = $pdo->prepare('INSERT INTO login_attempts (attempt_key, attempts, blocked_until) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE attempts = VALUES(attempts), blocked_until = VALUES(blocked_until)');
    $saveStatement->execute([$key, $attempts, $blockedUntil]);
}
function clearLoginAttempts($pdo, $key)
{
    $statement = $pdo->prepare('DELETE FROM login_attempts WHERE attempt_key = ?');
    $statement->execute([$key]);
}
function log_activity($pdo, $documentId, $action, $actor, $remark = null)
{
    $officeStatement = $pdo->prepare('SELECT office FROM users WHERE username = ? LIMIT 1');
    $officeStatement->execute([$actor]);
    $actorOffice = $officeStatement->fetchColumn();
    $statement = $pdo->prepare('INSERT INTO activity_logs (document_id, action, actor, actor_office, remark) VALUES (?, ?, ?, ?, ?)');
    $statement->execute([$documentId, $action, $actor, $actorOffice, $remark]);
}
function timeFilterValues($time)
{
    $filters = [
        '00:00-05:59' => ['start' => 0, 'end' => 6],
        '06:00-11:59' => ['start' => 6, 'end' => 12],
        '12:00-17:59' => ['start' => 12, 'end' => 18],
        '18:00-23:59' => ['start' => 18, 'end' => 24],
    ];
    return isset($filters[$time]) ? $filters[$time] : array();
}

try {
    $pdo = db();
    $action = isset($_GET['action']) ? $_GET['action'] : '';
    $sessionExpired = false;
    if ($action !== 'login' && $action !== 'logout') {
        $sessionExpired = expire_idle_session();
    }

    if ($action === 'session') {
        $sessionUser = isset($_SESSION['user']) ? $_SESSION['user'] : null;
        if ($sessionUser && !empty($sessionUser['id'])) {
            $sessionStatement = $pdo->prepare('SELECT id, username, full_name, office, role, profile_picture_path FROM users WHERE id = ? LIMIT 1');
            $sessionStatement->execute([(int)$sessionUser['id']]);
            $sessionUser = $sessionStatement->fetch() ?: null;
            if ($sessionUser) { $_SESSION['user'] = $sessionUser; }
        }
        respond([
            'ok' => true,
            'authenticated' => !empty($sessionUser),
            'expired' => $sessionExpired,
            'message' => $sessionExpired ? 'You were signed out after 15 minutes of inactivity. Sign in again.' : '',
            'user' => $sessionUser,
        ]);
    }
    if ($action === 'login') {
        $data = input();
        $username = trim((string)(isset($data['username']) ? $data['username'] : ''));
        $attemptKey = loginKey($username);
        if (loginIsBlocked($pdo, $attemptKey)) {
            respond(['ok' => false, 'message' => 'Too many failed attempts. Please try again in 5 minutes.'], 429);
        }
        $statement = $pdo->prepare('SELECT id, username, password_hash, full_name, office, role, profile_picture_path FROM users WHERE username = ? LIMIT 1');
        $statement->execute([$username]);
        $user = $statement->fetch();
        if (!$user || !password_verify((string)(isset($data['password']) ? $data['password'] : ''), $user['password_hash'])) {
            recordFailedLogin($pdo, $attemptKey);
            respond(['ok' => false, 'message' => 'Invalid username or password.'], 422);
        }
        clearLoginAttempts($pdo, $attemptKey);
        session_regenerate_id(true);
        unset($user['password_hash']);
        $_SESSION['user'] = $user;
        $_SESSION['last_activity'] = time();
        respond(['ok' => true, 'user' => $user]);
    }
    if ($action === 'logout') {
        $_SESSION = [];
        session_destroy();
        respond(['ok' => true]);
    }

    if ($action === 'verify_document') {
        $code = trim((string)(isset($_GET['code']) ? $_GET['code'] : (isset($_GET['track']) ? $_GET['track'] : '')));
        if ($code === '') { respond(['ok' => false, 'message' => 'Document code is required.'], 422); }
        $statement = $pdo->prepare('SELECT id, code, requisitioner, title, content, type, module_name AS module, location, target_office, origin_office, file_name, file_mime, file_size, created_at FROM documents WHERE code = ? LIMIT 1');
        $statement->execute([$code]);
        $document = $statement->fetch();
        if (!$document) { respond(['ok' => false, 'message' => 'Document not found.'], 404); }
        $historyStatement = $pdo->prepare('SELECT a.created_at, a.action, COALESCE(u.full_name, a.actor) AS actor, COALESCE(a.actor_office, u.office) AS actor_office, a.remark FROM activity_logs a LEFT JOIN users u ON u.username = a.actor WHERE a.document_id = ? ORDER BY a.id ASC');
        $historyStatement->execute([(int)$document['id']]);
        $history = $historyStatement->fetchAll();
        respond(['ok' => true, 'document' => $document, 'history' => $history]);
    }
    $user = require_login();
    if ($action === 'chat_contacts' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        $userId = (int)$user['id'];
        $statement = $pdo->prepare("SELECT u.id, u.full_name, u.office, u.role,
            (SELECT m.message FROM chat_messages m WHERE (m.sender_id = ? AND m.recipient_id = u.id) OR (m.sender_id = u.id AND m.recipient_id = ?) ORDER BY m.id DESC LIMIT 1) AS last_message,
            (SELECT m.created_at FROM chat_messages m WHERE (m.sender_id = ? AND m.recipient_id = u.id) OR (m.sender_id = u.id AND m.recipient_id = ?) ORDER BY m.id DESC LIMIT 1) AS last_message_at,
            (SELECT COUNT(*) FROM chat_messages m WHERE m.sender_id = u.id AND m.recipient_id = ? AND m.read_at IS NULL) AS unread_count
            FROM users u WHERE u.id <> ?
            ORDER BY (last_message_at IS NULL), last_message_at DESC, u.full_name");
        $statement->execute([$userId, $userId, $userId, $userId, $userId, $userId]);
        respond(['ok' => true, 'contacts' => $statement->fetchAll()]);
    }
    if ($action === 'chat_messages' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        $contactId = (int)(isset($_GET['user_id']) ? $_GET['user_id'] : 0);
        if ($contactId < 1 || $contactId === (int)$user['id']) { respond(['ok' => false, 'message' => 'Select a valid staff member.'], 422); }
        $contactStatement = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
        $contactStatement->execute([$contactId]);
        if (!$contactStatement->fetchColumn()) { respond(['ok' => false, 'message' => 'This staff account is no longer active.'], 404); }
        $statement = $pdo->prepare('SELECT id, sender_id, recipient_id, message, created_at FROM chat_messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?) ORDER BY id DESC LIMIT 200');
        $statement->execute([$user['id'], $contactId, $contactId, $user['id']]);
        $messages = $statement->fetchAll();
        $unreadIds = [];
        foreach ($messages as $message) {
            if ((int)$message['sender_id'] === $contactId && (int)$message['recipient_id'] === (int)$user['id']) {
                $unreadIds[] = (int)$message['id'];
            }
        }
        if ($unreadIds) {
            $placeholders = implode(', ', array_fill(0, count($unreadIds), '?'));
            $readStatement = $pdo->prepare('UPDATE chat_messages SET read_at = CURRENT_TIMESTAMP WHERE recipient_id = ? AND read_at IS NULL AND id IN (' . $placeholders . ')');
            $readStatement->execute(array_merge([(int)$user['id']], $unreadIds));
        }
        respond(['ok' => true, 'messages' => array_reverse($messages)]);
    }
    if ($action === 'send_chat_message' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $contactId = (int)(isset($data['user_id']) ? $data['user_id'] : 0);
        $message = trim((string)(isset($data['message']) ? $data['message'] : ''));
        if ($contactId < 1 || $contactId === (int)$user['id']) { respond(['ok' => false, 'message' => 'Select a valid staff member.'], 422); }
        if ($message === '') { respond(['ok' => false, 'message' => 'Enter a message before sending.'], 422); }
        if (strlen($message) > 8000) { respond(['ok' => false, 'message' => 'Messages must be 2000 characters or fewer.'], 422); }
        $messageLength = preg_match_all('/./us', $message, $characters);
        if ($messageLength === false) { respond(['ok' => false, 'message' => 'The message contains invalid text.'], 422); }
        if ($messageLength > 2000) { respond(['ok' => false, 'message' => 'Messages must be 2000 characters or fewer.'], 422); }
        $contactStatement = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
        $contactStatement->execute([$contactId]);
        if (!$contactStatement->fetchColumn()) { respond(['ok' => false, 'message' => 'This staff account is no longer active.'], 404); }
        $statement = $pdo->prepare('INSERT INTO chat_messages (sender_id, recipient_id, message) VALUES (?, ?, ?)');
        $statement->execute([$user['id'], $contactId, $message]);
        respond(['ok' => true, 'message' => 'Message sent.']);
    }
    if ($action === 'delete_chat' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $contactId = (int)(isset($data['user_id']) ? $data['user_id'] : 0);
        if ($contactId < 1 || $contactId === (int)$user['id']) { respond(['ok' => false, 'message' => 'Select a valid staff member.'], 422); }
        $contactStatement = $pdo->prepare('SELECT id FROM users WHERE id = ? LIMIT 1');
        $contactStatement->execute([$contactId]);
        if (!$contactStatement->fetchColumn()) { respond(['ok' => false, 'message' => 'This staff account is no longer active.'], 404); }
        $statement = $pdo->prepare('DELETE FROM chat_messages WHERE (sender_id = ? AND recipient_id = ?) OR (sender_id = ? AND recipient_id = ?)');
        $statement->execute([$user['id'], $contactId, $contactId, $user['id']]);
        respond(['ok' => true, 'message' => 'Conversation deleted for both participants.']);
    }
    if ($action === 'profile_picture' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $upload = isset($_FILES['profilePicture']) ? $_FILES['profilePicture'] : null;
        if (!$upload || $upload['error'] === UPLOAD_ERR_NO_FILE) { respond(['ok' => false, 'message' => 'Please choose a profile picture.'], 422); }
        if ($upload['error'] !== UPLOAD_ERR_OK) { respond(['ok' => false, 'message' => 'The profile picture could not be uploaded.'], 422); }
        if ($upload['size'] > 5 * 1024 * 1024) { respond(['ok' => false, 'message' => 'Profile picture must be 5 MB or smaller.'], 422); }
        $mime = (new finfo(FILEINFO_MIME_TYPE))->file($upload['tmp_name']);
        $extensions = ['image/jpeg' => 'jpg', 'image/png' => 'png', 'image/gif' => 'gif', 'image/webp' => 'webp'];
        if (!isset($extensions[$mime]) || @getimagesize($upload['tmp_name']) === false) { respond(['ok' => false, 'message' => 'Please upload a JPG, PNG, GIF, or WEBP image.'], 422); }
        $uploadDir = __DIR__ . DIRECTORY_SEPARATOR . 'uploads' . DIRECTORY_SEPARATOR . 'profile';
        if (!is_dir($uploadDir) && !mkdir($uploadDir, 0750, true) && !is_dir($uploadDir)) { respond(['ok' => false, 'message' => 'Profile picture folder could not be created.'], 500); }
        $storedName = bin2hex(random_bytes(16)) . '.' . $extensions[$mime];
        $storedPath = 'uploads/profile/' . $storedName;
        if (!move_uploaded_file($upload['tmp_name'], $uploadDir . DIRECTORY_SEPARATOR . $storedName)) { respond(['ok' => false, 'message' => 'The profile picture could not be saved.'], 500); }
        $oldStatement = $pdo->prepare('SELECT profile_picture_path FROM users WHERE id = ?');
        $oldStatement->execute([$user['id']]);
        $oldPath = $oldStatement->fetchColumn();
        $statement = $pdo->prepare('UPDATE users SET profile_picture_path = ? WHERE id = ?');
        $statement->execute([$storedPath, $user['id']]);
        if ($oldPath) {
            $oldFullPath = __DIR__ . DIRECTORY_SEPARATOR . str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $oldPath);
            if (is_file($oldFullPath)) { unlink($oldFullPath); }
        }
        $_SESSION['user']['profile_picture_path'] = $storedPath;
        respond(['ok' => true, 'message' => 'Profile picture updated successfully.', 'profile_picture_path' => $storedPath]);
    }
    if ($action === 'offices') {
        $offices = $pdo->query('SELECT name FROM offices WHERE is_active = 1 ORDER BY name')->fetchAll(PDO::FETCH_COLUMN);
        respond(['ok' => true, 'offices' => $offices]);
    }
    if ($action === 'document_types' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        $documentTypes = $pdo->query('SELECT id, name FROM document_types ORDER BY name')->fetchAll();
        respond(['ok' => true, 'document_types' => $documentTypes]);
    }
    if ($action === 'create_document_type' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $name = trim((string)(isset($data['name']) ? $data['name'] : ''));
        $nameLength = preg_match_all('/./us', $name, $characters);
        if ($name === '' || $nameLength === false || $nameLength > 80) { respond(['ok' => false, 'message' => 'Document type is required and must be 80 characters or fewer.'], 422); }
        try {
            $statement = $pdo->prepare('INSERT INTO document_types (name) VALUES (?)');
            $statement->execute([$name]);
        } catch (PDOException $error) {
            if ((int)$error->errorInfo[1] === 1062) { respond(['ok' => false, 'message' => 'That document type already exists.'], 422); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Document type added successfully.']);
    }
    if ($action === 'update_document_type' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $documentTypeId = (int)(isset($data['id']) ? $data['id'] : 0);
        $name = trim((string)(isset($data['name']) ? $data['name'] : ''));
        $nameLength = preg_match_all('/./us', $name, $characters);
        if ($documentTypeId < 1 || $name === '' || $nameLength === false || $nameLength > 80) { respond(['ok' => false, 'message' => 'A valid document type and name are required.'], 422); }
        $currentStatement = $pdo->prepare('SELECT name FROM document_types WHERE id = ? LIMIT 1');
        $currentStatement->execute([$documentTypeId]);
        $currentName = $currentStatement->fetchColumn();
        if (!$currentName) { respond(['ok' => false, 'message' => 'Document type not found.'], 404); }
        try {
            $pdo->beginTransaction();
            $statement = $pdo->prepare('UPDATE document_types SET name = ? WHERE id = ?');
            $statement->execute([$name, $documentTypeId]);
            if ($currentName !== $name) {
                $documentsStatement = $pdo->prepare('UPDATE documents SET type = ? WHERE type = ?');
                $documentsStatement->execute([$name, $currentName]);
            }
            $pdo->commit();
        } catch (PDOException $error) {
            if ($pdo->inTransaction()) { $pdo->rollBack(); }
            if ((int)$error->errorInfo[1] === 1062) { respond(['ok' => false, 'message' => 'That document type already exists.'], 422); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Document type updated successfully.']);
    }
    if ($action === 'delete_document_type' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $documentTypeId = (int)(isset($data['id']) ? $data['id'] : 0);
        if ($documentTypeId < 1) { respond(['ok' => false, 'message' => 'A valid document type is required.'], 422); }
        $typeStatement = $pdo->prepare('SELECT name FROM document_types WHERE id = ? LIMIT 1');
        $typeStatement->execute([$documentTypeId]);
        $documentType = $typeStatement->fetchColumn();
        if (!$documentType) { respond(['ok' => false, 'message' => 'Document type not found.'], 404); }
        $documentsStatement = $pdo->prepare('SELECT COUNT(*) FROM documents WHERE type = ?');
        $documentsStatement->execute([$documentType]);
        if ((int)$documentsStatement->fetchColumn() > 0) { respond(['ok' => false, 'message' => 'This type is used by existing documents. Change those documents to another type before deleting it.'], 422); }
        $statement = $pdo->prepare('DELETE FROM document_types WHERE id = ?');
        $statement->execute([$documentTypeId]);
        respond(['ok' => true, 'message' => 'Document type deleted successfully.']);
    }
    if ($action === 'manage_offices' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        require_admin($user);
        $offices = $pdo->query("SELECT o.id, o.name, (SELECT COUNT(*) FROM users u WHERE u.office = o.name) AS user_count FROM offices o WHERE o.is_active = 1 ORDER BY o.name")->fetchAll();
        respond(['ok' => true, 'offices' => $offices]);
    }
    if ($action === 'create_office' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $name = trim((string)(isset($data['name']) ? $data['name'] : ''));
        $nameLength = preg_match_all('/./us', $name, $characters);
        if ($name === '' || $nameLength === false || $nameLength > 120) { respond(['ok' => false, 'message' => 'Office name is required and must be 120 characters or fewer.'], 422); }
        if (is_removed_office($name)) { respond(['ok' => false, 'message' => 'IT Department is no longer an available office.'], 422); }
        $existingStatement = $pdo->prepare('SELECT id, is_active FROM offices WHERE name = ? LIMIT 1');
        $existingStatement->execute([$name]);
        $existingOffice = $existingStatement->fetch();
        if ($existingOffice) {
            if ((int)$existingOffice['is_active'] === 1) { respond(['ok' => false, 'message' => 'That office already exists.'], 422); }
            $restoreStatement = $pdo->prepare('UPDATE offices SET is_active = 1 WHERE id = ?');
            $restoreStatement->execute([(int)$existingOffice['id']]);
            respond(['ok' => true, 'message' => 'Office added successfully.']);
        }
        try {
            $statement = $pdo->prepare('INSERT INTO offices (name) VALUES (?)');
            $statement->execute([$name]);
        } catch (PDOException $error) {
            if ((int)$error->errorInfo[1] === 1062) { respond(['ok' => false, 'message' => 'That office already exists.'], 422); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Office added successfully.']);
    }
    if ($action === 'update_office' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $officeId = (int)(isset($data['id']) ? $data['id'] : 0);
        $name = trim((string)(isset($data['name']) ? $data['name'] : ''));
        $nameLength = preg_match_all('/./us', $name, $characters);
        if ($officeId < 1 || $name === '' || $nameLength === false || $nameLength > 120) { respond(['ok' => false, 'message' => 'A valid office and office name are required.'], 422); }
        if (is_removed_office($name)) { respond(['ok' => false, 'message' => 'IT Department is no longer an available office.'], 422); }
        $currentStatement = $pdo->prepare('SELECT name FROM offices WHERE id = ? AND is_active = 1 LIMIT 1');
        $currentStatement->execute([$officeId]);
        $currentName = $currentStatement->fetchColumn();
        if (!$currentName) { respond(['ok' => false, 'message' => 'Office not found.'], 404); }
        try {
            $pdo->beginTransaction();
            $statement = $pdo->prepare('UPDATE offices SET name = ? WHERE id = ? AND is_active = 1');
            $statement->execute([$name, $officeId]);
            if ($currentName !== $name) {
                $usersStatement = $pdo->prepare('UPDATE users SET office = ? WHERE office = ?');
                $usersStatement->execute([$name, $currentName]);
                $documentsStatement = $pdo->prepare("UPDATE documents SET target_office = ? WHERE target_office = ? AND module_name <> 'Complete'");
                $documentsStatement->execute([$name, $currentName]);
                $locationsStatement = $pdo->prepare('UPDATE documents SET location = ? WHERE location = ?');
                $locationsStatement->execute([$name, $currentName]);
            }
            $pdo->commit();
        } catch (PDOException $error) {
            if ($pdo->inTransaction()) { $pdo->rollBack(); }
            if ((int)$error->errorInfo[1] === 1062) { respond(['ok' => false, 'message' => 'That office name is already in use.'], 422); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Office updated successfully.', 'old_name' => $currentName, 'name' => $name]);
    }
    if ($action === 'delete_office' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $officeId = (int)(isset($data['id']) ? $data['id'] : 0);
        if ($officeId < 1) { respond(['ok' => false, 'message' => 'A valid office is required.'], 422); }
        $officeStatement = $pdo->prepare('SELECT name FROM offices WHERE id = ? AND is_active = 1 LIMIT 1');
        $officeStatement->execute([$officeId]);
        $officeName = $officeStatement->fetchColumn();
        if (!$officeName) { respond(['ok' => false, 'message' => 'Office not found.'], 404); }
        $userStatement = $pdo->prepare('SELECT COUNT(*) FROM users WHERE office = ?');
        $userStatement->execute([$officeName]);
        if ((int)$userStatement->fetchColumn() > 0) { respond(['ok' => false, 'message' => 'Reassign all users from this office before deleting it.'], 422); }
        $documentStatement = $pdo->prepare("SELECT COUNT(*) FROM documents WHERE target_office = ? AND module_name <> 'Complete'");
        $documentStatement->execute([$officeName]);
        if ((int)$documentStatement->fetchColumn() > 0) { respond(['ok' => false, 'message' => 'This office has active documents routed to it and cannot be deleted yet.'], 422); }
        $statement = $pdo->prepare('UPDATE offices SET is_active = 0 WHERE id = ? AND is_active = 1');
        $statement->execute([$officeId]);
        respond(['ok' => true, 'message' => 'Office deleted successfully.']);
    }
    if ($action === 'counts') {
        $counts = ['Documents' => 0, 'Incoming' => 0, 'Received' => 0, 'Outgoing' => 0, 'Hold' => 0, 'Complete' => 0];
        if ((isset($user['role']) ? $user['role'] : '') === 'administrator') {
            foreach ($pdo->query('SELECT module_name, COUNT(*) AS total FROM documents GROUP BY module_name') as $row) {
                if (array_key_exists($row['module_name'], $counts)) { $counts[$row['module_name']] = (int)$row['total']; }
            }
            $outgoingCount = $pdo->query("SELECT COUNT(*) FROM documents WHERE module_name <> 'Complete' AND id IN (SELECT DISTINCT document_id FROM activity_logs WHERE action LIKE 'Document forwarded to %')")->fetchColumn();
            $counts['Outgoing'] = (int)$outgoingCount;
        } else {
            $office = $user['office'];
            foreach ($pdo->query('SELECT module_name, COUNT(*) AS total FROM documents WHERE (target_office = ' . $pdo->quote($office) . ' OR module_name = ' . $pdo->quote('Complete') . ') GROUP BY module_name') as $row) {
                if (array_key_exists($row['module_name'], $counts)) { $counts[$row['module_name']] = (int)$row['total']; }
            }
            $outgoingStatement = $pdo->prepare('SELECT COUNT(*) FROM documents WHERE module_name <> ? AND id IN (SELECT DISTINCT document_id FROM activity_logs WHERE action LIKE ? AND actor = ?)');
            $outgoingStatement->execute(['Complete', 'Document forwarded to %', $user['username']]);
            $counts['Outgoing'] = (int)$outgoingStatement->fetchColumn();
        }
        $counts['Logs'] = (int)$pdo->query('SELECT COUNT(*) FROM activity_logs')->fetchColumn();
        respond(['ok' => true, 'counts' => $counts]);
    }
    if ($action === 'download') {
        $statement = $pdo->prepare('SELECT file_name, file_path, file_mime, file_size FROM documents WHERE id = ? LIMIT 1');
        $statement->execute([(int)((isset($_GET['id']) ? $_GET['id'] : 0))]);
        $file = $statement->fetch();
        $fullPath = $file && $file['file_path'] ? __DIR__ . DIRECTORY_SEPARATOR . $file['file_path'] : '';
        if (!$file || !$fullPath || !is_file($fullPath)) { respond(['ok' => false, 'message' => 'Attachment not found.'], 404); }
        header_remove('Content-Type');
        header('Content-Type: ' . ($file['file_mime'] ?: 'application/octet-stream'));
        header('Content-Disposition: attachment; filename="' . addslashes($file['file_name']) . '"');
        header('Content-Length: ' . filesize($fullPath));
        readfile($fullPath);
        exit;
    }
    if ($action === 'documents') {
        $module = trim((string)((isset($_GET['module']) ? $_GET['module'] : '')));
        $track = trim((string)((isset($_GET['track']) ? $_GET['track'] : '')));
        $search = trim((string)((isset($_GET['search']) ? $_GET['search'] : '')));
        $month = trim((string)((isset($_GET['month']) ? $_GET['month'] : '')));
        $time = trim((string)((isset($_GET['time']) ? $_GET['time'] : '')));
        $where = [];
        $values = [];
        if ($track !== '') { $where[] = 'code = ?'; $values[] = $track; }
        if ($month !== '') {
            $date = DateTime::createFromFormat('n/j/y', $month);
            if ($date !== false) {
                $where[] = "DATE_FORMAT(created_at, '%Y-%m') = ?";
                $values[] = $date->format('Y-m');
            }
        }
        if ($time !== '') {
            $timeValues = timeFilterValues($time);
            if (!empty($timeValues)) {
                $where[] = '(HOUR(created_at) >= ? AND HOUR(created_at) < ?)';
                $values[] = $timeValues['start'];
                $values[] = $timeValues['end'];
            }
        }
        if ($module === 'Outgoing') {
            $where[] = 'module_name <> ?';
            $values[] = 'Complete';
            $logSql = 'id IN (SELECT DISTINCT document_id FROM activity_logs WHERE action LIKE ?)';
            $logValues = ['Document forwarded to %'];
            if ((isset($user['role']) ? $user['role'] : '') !== 'administrator') {
                $logSql = 'id IN (SELECT DISTINCT document_id FROM activity_logs WHERE action LIKE ? AND actor = ?)';
                $logValues = ['Document forwarded to %', $user['username']];
            }
            $where[] = $logSql;
            $values = array_merge($values, $logValues);
        } elseif ($module === 'Documents') {
            $where[] = '(module_name = ? OR module_name = ?)';
            $values[] = 'Documents';
            $values[] = 'Incoming';
        } elseif ($module !== '') {
            $where[] = 'module_name = ?';
            $values[] = $module;
        }
        if ((isset($user['role']) ? $user['role'] : '') !== 'administrator' && $track === '' && $module === 'Received') {
            $where[] = '(LOWER(TRIM(target_office)) = LOWER(TRIM(?)) OR LOWER(TRIM(location)) = LOWER(TRIM(?)))';
            $values[] = $user['office'];
            $values[] = $user['office'];
        } elseif ((isset($user['role']) ? $user['role'] : '') !== 'administrator' && $track === '' && $module !== 'Complete' && $module !== 'Outgoing') {
            $where[] = 'LOWER(TRIM(target_office)) = LOWER(TRIM(?))';
            $values[] = $user['office'];
        }
        if ((isset($user['role']) ? $user['role'] : '') !== 'administrator' && $track === '' && $module === 'Complete') {
            $where[] = '(LOWER(TRIM(target_office)) = LOWER(TRIM(?)) OR LOWER(TRIM(location)) = LOWER(TRIM(?)) OR module_name = ?)';
            $values[] = $user['office'];
            $values[] = $user['office'];
            $values[] = 'Complete';
        }
        if ($search !== '') { $where[] = '(code LIKE ? OR requisitioner LIKE ? OR title LIKE ? OR content LIKE ? OR type LIKE ?)'; array_push($values, "%$search%", "%$search%", "%$search%", "%$search%", "%$search%"); }
        $sql = 'SELECT id, code, requisitioner, title, content, type, module_name AS module, location, target_office, origin_office, file_name, file_mime, file_size, created_at FROM documents';
        if ($where) { $sql .= ' WHERE ' . implode(' AND ', $where); }
        $sql .= ' ORDER BY created_at DESC';
        $statement = $pdo->prepare($sql);
        $statement->execute($values);
        $documents = $statement->fetchAll();
        $history = [];
        if ($track !== '' && $documents) {
            $historyStatement = $pdo->prepare('SELECT a.action, COALESCE(u.full_name, a.actor) AS actor, COALESCE(a.actor_office, u.office) AS actor_office, a.remark, a.created_at FROM activity_logs a LEFT JOIN users u ON u.username = a.actor WHERE a.document_id = ? ORDER BY a.created_at ASC, a.id ASC');
            $historyStatement->execute([(int)$documents[0]['id']]);
            $history = $historyStatement->fetchAll();
        }
        respond(['ok' => true, 'documents' => $documents, 'history' => $history]);
    }
    if ($action === 'update_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $documentId = (int)(isset($data['id']) ? $data['id'] : 0);
        foreach (['title', 'content', 'type'] as $field) {
            if (trim((string)((isset($data[$field]) ? $data[$field] : ''))) === '') { respond(['ok' => false, 'message' => 'All document fields are required.'], 422); }
        }
        if (!document_type_exists($pdo, $data['type'])) { respond(['ok' => false, 'message' => 'Select a document type from the available list.'], 422); }
        $requisitioner = trim((string)(isset($data['requisitioner']) ? $data['requisitioner'] : (isset($user['full_name']) ? $user['full_name'] : ''))) ?: (string)(isset($user['full_name']) ? $user['full_name'] : 'Office User');
        $where = 'id = ?';
        $values = [$requisitioner, trim($data['title']), trim($data['content']), trim($data['type']), $documentId];
        $statement = $pdo->prepare("UPDATE documents SET requisitioner = ?, title = ?, content = ?, type = ? WHERE $where");
        $statement->execute($values);
        if (!$statement->rowCount()) {
            $existsStatement = $pdo->prepare('SELECT COUNT(*) FROM documents WHERE id = ?');
            $existsStatement->execute([$documentId]);
            if (!(int)$existsStatement->fetchColumn()) { respond(['ok' => false, 'message' => 'Document not found or access denied.'], 404); }
        } else {
            log_activity($pdo, $documentId, 'Document updated', $user['username']);
        }
        respond(['ok' => true, 'message' => 'Document updated successfully.']);
    }
    if ($action === 'delete_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $documentId = (int)(isset($data['id']) ? $data['id'] : 0);
        $where = 'id = ?';
        $values = [$documentId];
        $fileStatement = $pdo->prepare("SELECT file_path FROM documents WHERE $where LIMIT 1");
        $fileStatement->execute($values);
        $document = $fileStatement->fetch(PDO::FETCH_ASSOC);
        if (!$document) { respond(['ok' => false, 'message' => 'Document not found or access denied.'], 404); }
        $deleteStatement = $pdo->prepare("DELETE FROM documents WHERE $where");
        $deleteStatement->execute($values);
        $filePath = $document['file_path'];
        if ($filePath) { $fullPath = __DIR__ . DIRECTORY_SEPARATOR . $filePath; if (is_file($fullPath)) { unlink($fullPath); } }
        log_activity($pdo, null, 'Document deleted', $user['username']);
        respond(['ok' => true, 'message' => 'Document deleted successfully.']);
    }
    if ($action === 'users' && $_SERVER['REQUEST_METHOD'] === 'GET') {
        require_admin($user);
        $users = $pdo->query('SELECT id, username, full_name, office, role, created_at FROM users ORDER BY full_name, username')->fetchAll();
        respond(['ok' => true, 'users' => $users]);
    }
    if ($action === 'delete_user' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $userId = (int)(isset($data['id']) ? $data['id'] : 0);
        if ($userId < 1) { respond(['ok' => false, 'message' => 'A valid user is required.'], 422); }
        if ($userId === (int)$user['id']) { respond(['ok' => false, 'message' => 'You cannot delete your own account.'], 422); }
        $statement = $pdo->prepare('DELETE FROM users WHERE id = ?');
        $statement->execute([$userId]);
        if (!$statement->rowCount()) { respond(['ok' => false, 'message' => 'User not found.'], 404); }
        respond(['ok' => true, 'message' => 'User deleted successfully.']);
    }
    if ($action === 'create_user' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        foreach (['username', 'fullName', 'office', 'password'] as $field) {
            if (trim((string)((isset($data[$field]) ? $data[$field] : ''))) === '') { respond(['ok' => false, 'message' => 'All user fields are required.'], 422); }
        }
        if (is_removed_office($data['office'])) { respond(['ok' => false, 'message' => 'IT Department is no longer an available office.'], 422); }
        if (!office_is_active($pdo, $data['office'])) { respond(['ok' => false, 'message' => 'Select an office from the active office list.'], 422); }
        if (strlen((string)$data['password']) < 6) { respond(['ok' => false, 'message' => 'Password must be at least 6 characters.'], 422); }
        $role = (isset($data['role']) ? $data['role'] : 'user') === 'administrator' ? 'administrator' : 'user';
        try {
            $statement = $pdo->prepare('INSERT INTO users (username, password_hash, full_name, office, role) VALUES (?, ?, ?, ?, ?)');
            $statement->execute([trim($data['username']), password_hash($data['password'], PASSWORD_DEFAULT), trim($data['fullName']), trim($data['office']), $role]);
        } catch (PDOException $error) {
            if ((int)$error->errorInfo[1] === 1062) { respond(['ok' => false, 'message' => 'That username is already in use.'], 422); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Office user created successfully.']);
    }
    if ($action === 'update_user' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $userId = (int)(isset($data['id']) ? $data['id'] : 0);
        foreach (['fullName', 'office'] as $field) {
            if (trim((string)((isset($data[$field]) ? $data[$field] : ''))) === '') { respond(['ok' => false, 'message' => 'Full name and office are required.'], 422); }
        }
        if (is_removed_office($data['office'])) { respond(['ok' => false, 'message' => 'IT Department is no longer an available office.'], 422); }
        if (!office_is_active($pdo, $data['office'])) { respond(['ok' => false, 'message' => 'Select an office from the active office list.'], 422); }
        $role = (isset($data['role']) ? $data['role'] : 'user') === 'administrator' ? 'administrator' : 'user';
        $fields = ['full_name = ?', 'office = ?', 'role = ?'];
        $values = [trim($data['fullName']), trim($data['office']), $role];
        if (trim((string)(isset($data['password']) ? $data['password'] : '')) !== '') {
            if (strlen((string)$data['password']) < 6) { respond(['ok' => false, 'message' => 'Password must be at least 6 characters.'], 422); }
            $fields[] = 'password_hash = ?';
            $values[] = password_hash($data['password'], PASSWORD_DEFAULT);
        }
        $values[] = $userId;
        $statement = $pdo->prepare('UPDATE users SET ' . implode(', ', $fields) . ' WHERE id = ?');
        $statement->execute($values);
        if (!$statement->rowCount()) { respond(['ok' => false, 'message' => 'User not found or no changes made.'], 404); }
        respond(['ok' => true, 'message' => 'User updated successfully.']);
    }
    if ($action === 'receive_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $documentId = (int)(isset($data['id']) ? $data['id'] : 0);
        $officeStatement = $pdo->prepare('SELECT office FROM users WHERE id = ? LIMIT 1');
        $officeStatement->execute([(int)$user['id']]);
        $location = trim((string)$officeStatement->fetchColumn());
        if ($location === '') { respond(['ok' => false, 'message' => 'Your account must have an assigned office before receiving documents.'], 422); }
        $remark = trim((string)(isset($data['remark']) ? $data['remark'] : ''));
        if ($remark === '') { respond(['ok' => false, 'message' => 'Please add a receiving remark before accepting the document.'], 422); }
        $where = "id = ? AND module_name = 'Incoming'";
        $values = [$location, $documentId];
        if ((isset($user['role']) ? $user['role'] : '') !== 'administrator') {
            $where .= ' AND LOWER(TRIM(target_office)) = LOWER(TRIM(?))';
            $values[] = $user['office'];
        }
        $pdo->beginTransaction();
        try {
            $statement = $pdo->prepare("UPDATE documents SET module_name = 'Received', location = ? WHERE $where");
            $statement->execute($values);
            if (!$statement->rowCount()) {
                $pdo->rollBack();
                respond(['ok' => false, 'message' => 'Only incoming documents assigned to your office can be received.'], 422);
            }
            log_activity($pdo, $documentId, 'Document received at ' . $location, $user['username'], $remark);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) { $pdo->rollBack(); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Document received successfully.']);
    }
    if ($action === 'forward_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $documentId = (int)(isset($data['id']) ? $data['id'] : 0);
        $targetOffice = trim((string)(isset($data['targetOffice']) ? $data['targetOffice'] : ''));
        $remark = trim((string)(isset($data['remark']) ? $data['remark'] : ''));
        if ($targetOffice === '') { respond(['ok' => false, 'message' => 'Please select a destination office.'], 422); }
        if (!office_is_active($pdo, $targetOffice)) { respond(['ok' => false, 'message' => 'Destination office does not exist.'], 422); }
        $where = "id = ? AND module_name = 'Received'";
        $values = [$targetOffice, $user['office'], $documentId];
        if ((isset($user['role']) ? $user['role'] : '') !== 'administrator') {
            $where .= ' AND (LOWER(TRIM(target_office)) = LOWER(TRIM(?)) OR LOWER(TRIM(location)) = LOWER(TRIM(?)))';
            $values = [$targetOffice, $user['office'], $documentId, $user['office'], $user['office']];
        }
        $pdo->beginTransaction();
        try {
            $statement = $pdo->prepare("UPDATE documents SET module_name = 'Incoming', target_office = ?, location = ? WHERE $where");
            $statement->execute($values);
            if (!$statement->rowCount()) {
                $pdo->rollBack();
                respond(['ok' => false, 'message' => 'Only a received document assigned to you can be forwarded.'], 422);
            }
            log_activity($pdo, $documentId, 'Document forwarded to ' . $targetOffice, $user['username'], $remark !== '' ? $remark : null);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) { $pdo->rollBack(); }
            throw $error;
        }
        respond(['ok' => true, 'message' => 'Document forwarded successfully.']);
    }
    if ($action === 'complete_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $documentId = (int)(isset($data['id']) ? $data['id'] : 0);
        $where = "id = ? AND module_name = 'Received'";
        $values = [$documentId];
        if ((isset($user['role']) ? $user['role'] : '') !== 'administrator') {
            $where .= ' AND (LOWER(TRIM(target_office)) = LOWER(TRIM(?)) OR LOWER(TRIM(location)) = LOWER(TRIM(?)))';
            $values[] = $user['office'];
            $values[] = $user['office'];
        }
        $statement = $pdo->prepare("UPDATE documents SET module_name = 'Complete', location = target_office WHERE $where");
        $statement->execute($values);
        if (!$statement->rowCount()) { respond(['ok' => false, 'message' => 'Only a received document assigned to you can be completed.'], 422); }
        log_activity($pdo, $documentId, 'Document marked complete', $user['username']);
        respond(['ok' => true, 'message' => 'Document marked as complete.']);
    }
    if ($action === 'create_document' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        foreach (['title', 'content', 'type'] as $field) {
            if (trim((string)((isset($data[$field]) ? $data[$field] : ''))) === '') { respond(['ok' => false, 'message' => 'All document fields are required.'], 422); }
        }
        if (!document_type_exists($pdo, $data['type'])) { respond(['ok' => false, 'message' => 'Select a document type from the available list.'], 422); }
        $requisitioner = trim((string)(isset($data['requisitioner']) ? $data['requisitioner'] : (isset($user['full_name']) ? $user['full_name'] : ''))) ?: (string)(isset($user['full_name']) ? $user['full_name'] : 'Office User');
        $upload = isset($_FILES['attachment']) ? $_FILES['attachment'] : null;
        $fileName = null;
        $filePath = null;
        $fileMime = null;
        $fileSize = null;
        if ($upload && $upload['error'] !== UPLOAD_ERR_NO_FILE) {
            if ($upload['error'] !== UPLOAD_ERR_OK) { respond(['ok' => false, 'message' => 'The attachment could not be uploaded.'], 422); }
            if ($upload['size'] > 10 * 1024 * 1024) { respond(['ok' => false, 'message' => 'Attachment must be 10 MB or smaller.'], 422); }
            $allowed = ['pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'txt', 'jpg', 'jpeg', 'png', 'gif', 'webp', 'zip'];
            $extension = strtolower(pathinfo($upload['name'], PATHINFO_EXTENSION));
            if (!in_array($extension, $allowed, true)) { respond(['ok' => false, 'message' => 'This file type is not allowed.'], 422); }
            $uploadDir = __DIR__ . DIRECTORY_SEPARATOR . 'uploads';
            if (!is_dir($uploadDir) && !mkdir($uploadDir, 0750, true) && !is_dir($uploadDir)) { respond(['ok' => false, 'message' => 'Upload folder could not be created.'], 500); }
            if (!file_exists($uploadDir . DIRECTORY_SEPARATOR . '.htaccess')) { file_put_contents($uploadDir . DIRECTORY_SEPARATOR . '.htaccess', "Options -Indexes\n<FilesMatch \"\\.(php|phtml|phar)$\">\n  Require all denied\n</FilesMatch>\n"); }
            $storedName = bin2hex(random_bytes(16)) . '.' . $extension;
            if (!move_uploaded_file($upload['tmp_name'], $uploadDir . DIRECTORY_SEPARATOR . $storedName)) { respond(['ok' => false, 'message' => 'The attachment could not be saved.'], 500); }
            $fileName = basename($upload['name']);
            $filePath = 'uploads/' . $storedName;
            $fileMime = (new finfo(FILEINFO_MIME_TYPE))->file($uploadDir . DIRECTORY_SEPARATOR . $storedName) ?: 'application/octet-stream';
            $fileSize = (int)$upload['size'];
        }
        $targetOffice = trim((string)(isset($data['targetOffice']) ? $data['targetOffice'] : ''));
        if ($targetOffice === '') { respond(['ok' => false, 'message' => 'Please select a destination office.'], 422); }
        if (!office_is_active($pdo, $targetOffice)) { respond(['ok' => false, 'message' => 'Destination office does not exist.'], 422); }
        $module = 'Incoming';
        $originOffice = trim((string)(isset($user['office']) ? $user['office'] : '')) ?: 'Records Office';
        $location = 'Records Office';
        $trackingDate = date('Y-m-d');
        $lockName = 'doctrack-code-' . $trackingDate;
        $lockStatement = $pdo->prepare('SELECT GET_LOCK(?, 10)');
        $lockStatement->execute([$lockName]);
        if ((int)$lockStatement->fetchColumn() !== 1) { respond(['ok' => false, 'message' => 'Could not generate a tracking number. Please try again.'], 503); }
        $pdo->beginTransaction();
        try {
            $sequenceStatement = $pdo->prepare('SELECT COALESCE(MAX(CAST(SUBSTRING(code, 12) AS UNSIGNED)), 0) FROM documents WHERE code LIKE ?');
            $statement = $pdo->prepare('INSERT INTO documents (code, requisitioner, title, content, type, module_name, location, target_office, origin_office, file_name, file_path, file_mime, file_size) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
            $inserted = false;
            $documentId = 0;
            for ($attempt = 0; $attempt < 5; $attempt++) {
                $sequenceStatement->execute([$trackingDate . '-%']);
                $sequence = (int)$sequenceStatement->fetchColumn() + 1;
                $code = sprintf('%s-%03d', $trackingDate, $sequence);
                try {
                    $statement->execute([$code, $requisitioner, trim($data['title']), trim($data['content']), trim($data['type']), $module, $location, $targetOffice, $originOffice, $fileName, $filePath, $fileMime, $fileSize]);
                    $documentId = (int)$pdo->lastInsertId();
                    $inserted = true;
                    break;
                } catch (PDOException $error) {
                    if ((int)$error->getCode() !== 23000 || (int)$error->errorInfo[1] !== 1062) {
                        throw $error;
                    }
                }
            }
            if (!$inserted) {
                throw new RuntimeException('Could not allocate a unique tracking number after multiple attempts.');
            }
            log_activity($pdo, $documentId, 'Document created', $user['username']);
            $pdo->commit();
        } catch (Throwable $error) {
            if ($pdo->inTransaction()) { $pdo->rollBack(); }
            if ($filePath) {
                $fullPath = __DIR__ . DIRECTORY_SEPARATOR . str_replace(['/', '\\'], DIRECTORY_SEPARATOR, $filePath);
                if (is_file($fullPath)) { unlink($fullPath); }
            }
            throw $error;
        } finally {
            $pdo->prepare('SELECT RELEASE_LOCK(?)')->execute([$lockName]);
        }
        respond(['ok' => true, 'message' => 'Document added successfully.', 'code' => $code]);
    }
    if ($action === 'change_password' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        $data = input();
        $statement = $pdo->prepare('SELECT password_hash FROM users WHERE id = ?');
        $statement->execute([$user['id']]);
        $current = $statement->fetchColumn();
        if (!$current || !password_verify((string)(isset($data['currentPassword']) ? $data['currentPassword'] : ''), $current)) { respond(['ok' => false, 'message' => 'Current password is incorrect.'], 422); }
        $newPassword = (string)(isset($data['newPassword']) ? $data['newPassword'] : '');
        if (strlen($newPassword) < 6 || $newPassword !== (string)(isset($data['confirmPassword']) ? $data['confirmPassword'] : '')) { respond(['ok' => false, 'message' => 'New passwords must match and be at least 6 characters.'], 422); }
        $statement = $pdo->prepare('UPDATE users SET password_hash = ? WHERE id = ?');
        $statement->execute([password_hash($newPassword, PASSWORD_DEFAULT), $user['id']]);
        respond(['ok' => true, 'message' => 'Password updated successfully.']);
    }
    if ($action === 'logs') {
        require_admin($user);
        $logs = $pdo->query('SELECT a.id, a.document_id, d.code AS document_code, a.action, COALESCE(u.full_name, a.actor) AS actor, COALESCE(a.actor_office, u.office) AS actor_office, a.remark, a.created_at FROM activity_logs a LEFT JOIN documents d ON d.id = a.document_id LEFT JOIN users u ON u.username = a.actor ORDER BY a.created_at DESC LIMIT 500')->fetchAll();
        respond(['ok' => true, 'logs' => $logs]);
    }
    if ($action === 'delete_log' && $_SERVER['REQUEST_METHOD'] === 'POST') {
        require_admin($user);
        $data = input();
        $logId = (int)(isset($data['id']) ? $data['id'] : 0);
        $statement = $pdo->prepare('DELETE FROM activity_logs WHERE id = ?');
        $statement->execute([$logId]);
        if (!$statement->rowCount()) { respond(['ok' => false, 'message' => 'Log entry not found.'], 404); }
        respond(['ok' => true, 'message' => 'Log entry deleted successfully.']);
    }
    respond(['ok' => false, 'message' => 'Unknown action.'], 404);
} catch (Throwable $error) {
    respond(['ok' => false, 'message' => 'Database error: ' . $error->getMessage()], 500);
}
