<?php
$localConfigPath = __DIR__ . '/config.local.php';
$localConfig = is_file($localConfigPath) ? require $localConfigPath : [];
if (!is_array($localConfig)) {
    throw new RuntimeException('config.local.php must return an array.');
}

function configuration_value($name, $localConfig, $default = null)
{
    $value = getenv($name);
    if ($value !== false) {
        return $value;
    }
    if (array_key_exists($name, $localConfig)) {
        return (string)$localConfig[$name];
    }
    if ($default !== null) {
        return $default;
    }
    throw new RuntimeException('Missing required configuration: ' . $name);
}

define('DB_HOST', configuration_value('DB_HOST', $localConfig));
define('DB_NAME', configuration_value('DB_NAME', $localConfig));
define('DB_USER', configuration_value('DB_USER', $localConfig));
define('DB_PASS', configuration_value('DB_PASS', $localConfig));
define('DB_PORT', configuration_value('DB_PORT', $localConfig, '3306'));
define('INITIAL_ADMIN_PASSWORD', configuration_value('INITIAL_ADMIN_PASSWORD', $localConfig, ''));
const DOCUMENT_TYPES = [
    'Purchase Request',
    'Purchase Order',
    'Reimbursement',
    'Cash Advance',
    'PPMP',
    'Memorandum',
    'Letter',
    'Report',
];
const OFFICE_DIRECTORY = [
    'MCC Office',
    'Malasakit Office',
    'Chief Nurse Office',
    'Pharmacy Office',
    'PhilHealth Office',
    'HR Office',
    'Station 1',
    'Station 2',
    'Supply Office',
    'COA Office',
    'Accounting Office',
    'Budget Office',
    'Records Office',
    'ICT Office',
    'Cashier Office',
    'OPD',
    'Procurement Office',
];
const REMOVED_OFFICES = ['IT Department'];

function is_removed_office($office)
{
    foreach (REMOVED_OFFICES as $removedOffice) {
        if (strcasecmp(trim((string)$office), $removedOffice) === 0) {
            return true;
        }
    }
    return false;
}

function db()
{
    static $pdo;
    if ($pdo instanceof PDO) {
        return $pdo;
    }

    $pdo = new PDO('mysql:host=' . DB_HOST . ';port=' . DB_PORT . ';dbname=' . DB_NAME . ';charset=utf8mb4', DB_USER, DB_PASS, [
        PDO::ATTR_ERRMODE => PDO::ERRMODE_EXCEPTION,
        PDO::ATTR_DEFAULT_FETCH_MODE => PDO::FETCH_ASSOC,
        PDO::ATTR_EMULATE_PREPARES => false,
    ]);
    initialize_database($pdo);
    return $pdo;
}

function initialize_database($pdo)
{
    $pdo->exec("CREATE TABLE IF NOT EXISTS users (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        username VARCHAR(80) NOT NULL UNIQUE,
        password_hash VARCHAR(255) NOT NULL,
        full_name VARCHAR(120) NOT NULL,
        office VARCHAR(120) NOT NULL DEFAULT 'ICT Office',
           created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
           role VARCHAR(30) NOT NULL DEFAULT 'user'
    ) ENGINE=InnoDB");
    $officeTableCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?');
    $officeTableCheck->execute([DB_NAME, 'offices']);
    $officesTableExists = (bool)$officeTableCheck->fetchColumn();
    $pdo->exec("CREATE TABLE IF NOT EXISTS offices (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(120) NOT NULL UNIQUE,
        is_active TINYINT(1) NOT NULL DEFAULT 1,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    if (!$officesTableExists) {
        $saveOffice = $pdo->prepare('INSERT IGNORE INTO offices (name) VALUES (?)');
        foreach (OFFICE_DIRECTORY as $office) {
            if (!is_removed_office($office)) {
                $saveOffice->execute([$office]);
            }
        }
        $existingOffices = $pdo->query("SELECT DISTINCT office FROM users WHERE office <> ''")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($existingOffices as $office) {
            $office = trim((string)$office);
            if ($office !== '' && !is_removed_office($office)) {
                $saveOffice->execute([$office]);
            }
        }
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS documents (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        code VARCHAR(32) NOT NULL UNIQUE,
        requisitioner VARCHAR(160) NOT NULL,
        title VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        type VARCHAR(80) NOT NULL,
        module_name VARCHAR(40) NOT NULL DEFAULT 'Documents',
        location VARCHAR(160) NOT NULL DEFAULT 'Records Office',
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
        INDEX idx_documents_module (module_name),
        INDEX idx_documents_code (code)
    ) ENGINE=InnoDB");
    $targetCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $targetCheck->execute([DB_NAME, 'documents', 'target_office']);
    if (!(int)$targetCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE documents ADD COLUMN target_office VARCHAR(120) NULL AFTER location");
    }
    $pdo->exec("UPDATE documents SET target_office = location WHERE target_office IS NULL OR target_office = ''");
    $originCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $originCheck->execute([DB_NAME, 'documents', 'origin_office']);
    if (!(int)$originCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE documents ADD COLUMN origin_office VARCHAR(120) NULL AFTER target_office");
    }
    $pdo->exec("UPDATE documents SET origin_office = location WHERE origin_office IS NULL OR origin_office = ''");
    $roleCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $roleCheck->execute([DB_NAME, 'users', 'role']);
    if (!(int)$roleCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE users ADD COLUMN role VARCHAR(30) NOT NULL DEFAULT 'user'");
    }
    $profilePictureCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $profilePictureCheck->execute([DB_NAME, 'users', 'profile_picture_path']);
    if (!(int)$profilePictureCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE users ADD COLUMN profile_picture_path VARCHAR(255) NULL");
    }
    foreach ([
        'file_name' => 'VARCHAR(255) NULL',
        'file_path' => 'VARCHAR(255) NULL',
        'file_mime' => 'VARCHAR(120) NULL',
        'file_size' => 'BIGINT UNSIGNED NULL',
    ] as $column => $definition) {
        $check = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
        $check->execute([DB_NAME, 'documents', $column]);
        if (!(int)$check->fetchColumn()) {
            $pdo->exec("ALTER TABLE documents ADD COLUMN `$column` $definition");
        }
    }
    $documentTypeTableCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ?');
    $documentTypeTableCheck->execute([DB_NAME, 'document_types']);
    $documentTypesTableExists = (bool)$documentTypeTableCheck->fetchColumn();
    $pdo->exec("CREATE TABLE IF NOT EXISTS document_types (
        id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        name VARCHAR(80) NOT NULL UNIQUE,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    if (!$documentTypesTableExists) {
        $saveDocumentType = $pdo->prepare('INSERT IGNORE INTO document_types (name) VALUES (?)');
        foreach (DOCUMENT_TYPES as $documentType) {
            $saveDocumentType->execute([$documentType]);
        }
        $existingDocumentTypes = $pdo->query("SELECT DISTINCT type FROM documents WHERE type <> ''")->fetchAll(PDO::FETCH_COLUMN);
        foreach ($existingDocumentTypes as $documentType) {
            $documentType = trim((string)$documentType);
            if ($documentType !== '') {
                $saveDocumentType->execute([$documentType]);
            }
        }
    }
    $pdo->exec("UPDATE users SET role = 'administrator' WHERE username = 'gilbert'");
    $pdo->exec("CREATE TABLE IF NOT EXISTS activity_logs (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        document_id BIGINT UNSIGNED NULL,
        action VARCHAR(80) NOT NULL,
        actor VARCHAR(80) NOT NULL,
        actor_office VARCHAR(120) NULL,
        remark TEXT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        CONSTRAINT fk_log_document FOREIGN KEY (document_id) REFERENCES documents(id) ON DELETE SET NULL
    ) ENGINE=InnoDB");
    $actorOfficeCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $actorOfficeCheck->execute([DB_NAME, 'activity_logs', 'actor_office']);
    if (!(int)$actorOfficeCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE activity_logs ADD COLUMN actor_office VARCHAR(120) NULL AFTER actor");
    }
    $remarkCheck = $pdo->prepare('SELECT COUNT(*) FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = ? AND TABLE_NAME = ? AND COLUMN_NAME = ?');
    $remarkCheck->execute([DB_NAME, 'activity_logs', 'remark']);
    if (!(int)$remarkCheck->fetchColumn()) {
        $pdo->exec("ALTER TABLE activity_logs ADD COLUMN remark TEXT NULL AFTER actor");
    }
    $pdo->exec("CREATE TABLE IF NOT EXISTS login_attempts (
        attempt_key CHAR(64) PRIMARY KEY,
        attempts TINYINT UNSIGNED NOT NULL DEFAULT 0,
        blocked_until DATETIME NULL,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");
    $pdo->exec("CREATE TABLE IF NOT EXISTS chat_messages (
        id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
        sender_id INT UNSIGNED NOT NULL,
        recipient_id INT UNSIGNED NOT NULL,
        message TEXT NOT NULL,
        created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
        read_at TIMESTAMP NULL DEFAULT NULL,
        INDEX idx_chat_sender_recipient (sender_id, recipient_id, id),
        INDEX idx_chat_recipient_unread (recipient_id, sender_id, read_at),
        CONSTRAINT fk_chat_sender FOREIGN KEY (sender_id) REFERENCES users(id) ON DELETE CASCADE,
        CONSTRAINT fk_chat_recipient FOREIGN KEY (recipient_id) REFERENCES users(id) ON DELETE CASCADE
    ) ENGINE=InnoDB");

    $user = $pdo->query("SELECT id FROM users WHERE username = 'gilbert' LIMIT 1")->fetchColumn();
    if (!$user && INITIAL_ADMIN_PASSWORD !== '') {
        $statement = $pdo->prepare('INSERT INTO users (username, password_hash, full_name, office, role) VALUES (?, ?, ?, ?, ?)');
        $statement->execute(['gilbert', password_hash(INITIAL_ADMIN_PASSWORD, PASSWORD_DEFAULT), 'Gilbert Consigna', 'ICT Office', 'administrator']);
    }
}
