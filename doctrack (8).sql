-- phpMyAdmin SQL Dump
-- version 5.2.3
-- https://www.phpmyadmin.net/
--
-- Host: 127.0.0.1
-- Generation Time: Dec 15, 2026 at 03:46 AM
-- Server version: 10.11.16-MariaDB
-- PHP Version: 8.5.12

SET SQL_MODE = "NO_AUTO_VALUE_ON_ZERO";
START TRANSACTION;
SET time_zone = "+00:00";


/*!40101 SET @OLD_CHARACTER_SET_CLIENT=@@CHARACTER_SET_CLIENT */;
/*!40101 SET @OLD_CHARACTER_SET_RESULTS=@@CHARACTER_SET_RESULTS */;
/*!40101 SET @OLD_COLLATION_CONNECTION=@@COLLATION_CONNECTION */;
/*!40101 SET NAMES utf8mb4 */;

--
-- Database: `doctrack`
--

-- --------------------------------------------------------

--
-- Table structure for table `activity_logs`
--

CREATE TABLE `activity_logs` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `document_id` bigint(20) UNSIGNED DEFAULT NULL,
  `action` varchar(80) NOT NULL,
  `actor` varchar(80) NOT NULL,
  `actor_office` varchar(120) DEFAULT NULL,
  `remark` text DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `activity_logs`
--

INSERT INTO `activity_logs` (`id`, `document_id`, `action`, `actor`, `actor_office`, `remark`, `created_at`) VALUES
(113, 55, 'Document created', 'gilbert', 'ICT Office', NULL, '2026-12-07 03:31:44'),
(114, 55, 'Document received at Admin Office', 'rosemarie', 'Admin Office', 'Okay for signing', '2026-12-07 03:33:38'),
(115, 55, 'Document forwarded to HR Office', 'rosemarie', 'Admin Office', 'For asdff', '2026-12-07 03:38:05'),
(116, 55, 'Document received at HR Office', 'junmar', 'HR Office', 'receive', '2026-12-07 03:39:59'),
(117, 55, 'Document marked complete', 'junmar', 'HR Office', NULL, '2026-12-07 03:40:18');

-- --------------------------------------------------------

--
-- Table structure for table `chat_messages`
--

CREATE TABLE `chat_messages` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `sender_id` int(10) UNSIGNED NOT NULL,
  `recipient_id` int(10) UNSIGNED NOT NULL,
  `message` text NOT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `read_at` timestamp NULL DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- --------------------------------------------------------

--
-- Table structure for table `documents`
--

CREATE TABLE `documents` (
  `id` bigint(20) UNSIGNED NOT NULL,
  `code` varchar(32) NOT NULL,
  `requisitioner` varchar(160) NOT NULL,
  `title` varchar(255) NOT NULL,
  `content` text NOT NULL,
  `type` varchar(80) NOT NULL,
  `module_name` varchar(40) NOT NULL DEFAULT 'Documents',
  `location` varchar(160) NOT NULL DEFAULT 'Records Office',
  `target_office` varchar(120) DEFAULT NULL,
  `origin_office` varchar(120) DEFAULT NULL,
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `file_name` varchar(255) DEFAULT NULL,
  `file_path` varchar(255) DEFAULT NULL,
  `file_mime` varchar(120) DEFAULT NULL,
  `file_size` bigint(20) UNSIGNED DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `documents`
--

INSERT INTO `documents` (`id`, `code`, `requisitioner`, `title`, `content`, `type`, `module_name`, `location`, `target_office`, `origin_office`, `created_at`, `updated_at`, `file_name`, `file_path`, `file_mime`, `file_size`) VALUES
(55, '2026-12-07-001', 'CONSIGNA, GILBERT B.  JR', 'CTO for application', 'For Sign', 'CTO', 'Complete', 'HR Office', 'HR Office', 'ICT Office', '2026-12-07 03:31:44', '2026-12-07 03:40:18', 'DM-No.-11-357_002-vacant-position.pdf', 'uploads/8e542361eaf381d4ace7be082daa0162.pdf', 'application/pdf', 1419087);

-- --------------------------------------------------------

--
-- Table structure for table `document_types`
--

CREATE TABLE `document_types` (
  `id` int(10) UNSIGNED NOT NULL,
  `name` varchar(80) NOT NULL,
  `created_at` timestamp NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `document_types`
--

INSERT INTO `document_types` (`id`, `name`, `created_at`) VALUES
(1, 'Purchase Request', '2026-11-18 04:46:25'),
(2, 'Purchase Order', '2026-11-18 04:46:25'),
(3, 'Reimbursement', '2026-11-18 04:46:25'),
(4, 'Disbursement Voucher', '2026-11-18 04:46:25'),
(5, 'PPMP', '2026-11-18 04:46:25'),
(6, 'Memorandum', '2026-11-18 04:46:25'),
(7, 'Letter', '2026-11-18 04:46:25'),
(8, 'Report', '2026-11-18 04:46:25'),
(10, 'CTO', '2026-11-18 05:15:25'),
(11, 'Hospital Order', '2026-11-18 05:16:57'),
(12, 'Leave Application', '2026-11-18 05:17:13'),
(13, 'Payroll', '2026-11-18 05:17:33'),
(14, 'NOSA/Longevity Pay', '2026-11-18 05:17:54');

-- --------------------------------------------------------

--
-- Table structure for table `login_attempts`
--

CREATE TABLE `login_attempts` (
  `attempt_key` char(64) NOT NULL,
  `attempts` tinyint(3) UNSIGNED NOT NULL DEFAULT 0,
  `blocked_until` datetime DEFAULT NULL,
  `updated_at` timestamp NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `login_attempts`
--

INSERT INTO `login_attempts` (`attempt_key`, `attempts`, `blocked_until`, `updated_at`) VALUES
('d542081cccab6d28376987429bf7d74342634e4b9bef1006c715d109c9918583', 3, NULL, '2026-11-18 04:47:41');

-- --------------------------------------------------------

--
-- Table structure for table `offices`
--

CREATE TABLE `offices` (
  `id` int(10) UNSIGNED NOT NULL,
  `name` varchar(120) NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` timestamp NULL DEFAULT current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `offices`
--

INSERT INTO `offices` (`id`, `name`, `is_active`, `created_at`) VALUES
(1, 'MCC Office', 1, '2026-11-18 04:39:16'),
(2, 'Malasakit Office', 1, '2026-11-18 04:39:16'),
(3, 'Chief Nurse Office', 1, '2026-11-18 04:39:16'),
(4, 'Pharmacy Office', 1, '2026-11-18 04:39:16'),
(5, 'PhilHealth Office', 1, '2026-11-18 04:39:16'),
(6, 'HR Office', 1, '2026-11-18 04:39:16'),
(7, 'Station 1', 1, '2026-11-18 04:39:16'),
(8, 'Station 2', 1, '2026-11-18 04:39:16'),
(9, 'Supply Office', 1, '2026-11-18 04:39:16'),
(10, 'COA Office', 1, '2026-11-18 04:39:16'),
(11, 'Accounting Office', 1, '2026-11-18 04:39:16'),
(12, 'Budget Office', 1, '2026-11-18 04:39:16'),
(13, 'Records Office', 1, '2026-11-18 04:39:16'),
(14, 'ICT Office', 1, '2026-11-18 04:39:16'),
(15, 'Cashier Office', 1, '2026-11-18 04:39:16'),
(16, 'OPD', 1, '2026-11-18 04:39:16'),
(17, 'Procurement Office', 1, '2026-11-18 04:39:16'),
(723, 'Admin Office', 1, '2026-11-18 04:58:48'),
(724, 'BAC Office', 1, '2026-11-18 04:59:27'),
(725, 'Engineering Office', 1, '2026-11-18 05:02:00'),
(726, 'Dietary Office', 1, '2026-12-07 03:23:12');

-- --------------------------------------------------------

--
-- Table structure for table `users`
--

CREATE TABLE `users` (
  `id` int(10) UNSIGNED NOT NULL,
  `username` varchar(80) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `full_name` varchar(120) NOT NULL,
  `office` varchar(120) NOT NULL DEFAULT 'ICT Office',
  `created_at` timestamp NOT NULL DEFAULT current_timestamp(),
  `role` varchar(30) NOT NULL DEFAULT 'user',
  `profile_picture_path` varchar(255) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

--
-- Dumping data for table `users`
--

INSERT INTO `users` (`id`, `username`, `password_hash`, `full_name`, `office`, `created_at`, `role`, `profile_picture_path`) VALUES
(1, 'gilbert', '$2y$12$GBHAnY6BzAul/pXq6wRB/uvIuHsmbpi0EZpaw8eLYPRIYTnceMBEK', 'CONSIGNA, GILBERT B.  JR', 'ICT Office', '2026-11-18 01:51:39', 'administrator', 'uploads/profile/1e4c20db7e2bf03b4c4e4424f2ad203c.png'),
(2, 'nelmar', '$2y$12$9fAvH2rQ52zYae2kD.bMwexqBqjvEafDolBPUvtAYmcCYw1ROnmt6', 'MONTEDERAMOS, NELMAR T.', 'ICT Office', '2026-11-18 02:55:49', 'administrator', NULL),
(3, 'KIRT', '$2y$12$Nmg4awR5LWbB8adCP7LPxuFkLguB1etqS9SyQRUn9N7C/nLVIpbYC', 'CONSIGNA, KIRT JOHN DAVE C.', 'Malasakit Office', '2026-11-18 02:56:50', 'user', NULL),
(4, 'MARK', '$2y$12$eFcCjBSz4AQHnFw95DLKqOZSVMK95IyBWDPDxBszt3s35eZXjEqZC', 'VILLAZON, MARK ALFIE N.', 'ICT Office', '2026-11-18 04:36:22', 'administrator', NULL),
(5, 'alphe', '$2y$12$wEGZBDvCPgJBmftx8g50PuCPfBjbyDxNYK2PlUDGobtFRYDXu2Buq', 'ADLAO, ALPHE P.', 'Station 1', '2026-12-07 03:12:42', 'user', NULL),
(6, 'marichona', '$2y$12$2mqPvJ2cLsj27/mmwJdtle.Z53o9yVE34TUM156FmBtuohfwoYt0u', 'AJOC, MARICHONA A.', 'Station 1', '2026-12-07 03:13:12', 'user', NULL),
(7, 'mitch', '$2y$12$50.ayi3wWDDXupqVEuIfbup93TZ79UvqO8OstOFQYJPJV86O7YnbO', 'TOKONG, MITCHEL A.', 'Supply Office', '2026-12-07 03:13:52', 'user', NULL),
(8, 'norman', '$2y$12$cTkcHdoY5TOxPhspVADlM.G0dtejawT/k/fTMzFgAGl9GnCqkQCQS', 'GOLO, NORMAN ARIS C.', 'BAC Office', '2026-12-07 03:14:48', 'user', NULL),
(9, 'rhea', '$2y$12$MV3XNW8LV3aR3DO.gUafsOW6n9Ly3nB2N/Yjv5qB00Aqt9F2dpd6.', 'ROCOLCOL, RHEA B.', 'Supply Office', '2026-12-07 03:15:23', 'user', NULL),
(10, 'zha', '$2y$12$8xBUYXygOc4YhEJiEhlKxeQCQymgpIs8fJnewxfZhe.p6BhG3xIqK', 'DOMAGTOY, ZHARENANE G.', 'MCC Office', '2026-12-07 03:16:12', 'user', NULL),
(11, 'denmar', '$2y$12$hogQBSv2PNIO3/8R85/Jk.yRYCTgS0ziOOgTvlS0Y3mRWgaaz4RxW', 'MURILLA, DENMAR A.', 'Records Office', '2026-12-07 03:16:57', 'user', NULL),
(12, 'jhia', '$2y$12$cx7BuZVQzf0sdh1YyoR.c.AMwH6Afr63CznFeZKHQc7EinTGWU3UW', 'MURILLON, JHIA CARA D.', 'Accounting Office', '2026-12-07 03:18:08', 'user', NULL),
(13, 'louie', '$2y$12$bJGQn7gwxWDqLTq3OG5c8OyfV6Ssuu6o5VGuyRkHK3bknhUqbaD6a', 'ABASOLO, LOUIE EMMANUEL S.', 'Accounting Office', '2026-12-07 03:18:50', 'user', NULL),
(14, 'geonard', '$2y$12$G3hv/ZZx68lKDgVG8GRO3uVXoykka0Kqw0V5BZNpwXYC9njbyGc/K', 'DULGUIME, GEONARD G.', 'Accounting Office', '2026-12-07 03:19:22', 'user', NULL),
(15, 'bernadette', '$2y$12$ZZKwwq9bUgDwVvEnoN72WujxD5WqO5A3771BzyxQhPSkfoM.1rWP6', 'ROSETE, BERNADETTE E.', 'Records Office', '2026-12-07 03:20:44', 'user', NULL),
(16, 'charlyn', '$2y$12$YMIMv3bvjyabxVDDTS9ve.UHB/Vwk8eUg9//zalFUCEXI59ALvBEW', 'POLVOROSA, CHARLYN JOY S.', 'Cashier Office', '2026-12-07 03:21:39', 'user', NULL),
(17, 'anthony', '$2y$12$tQ1N/I5NoMSso0DNzNwpgOy.T7k2Q7hns.F8gtxTInEYPk8kaiZ8K', 'BAUTISTA, ANTHONY A.', 'Dietary Office', '2026-12-07 03:23:51', 'user', NULL),
(18, 'rosemarie', '$2y$12$D6xBQjCRgpILHdZe8aM8Xu1qEOrBbffBQHb8P.3hx2zI44HLmbcy6', 'PORPAYAS, ROSEMARIE C.', 'Admin Office', '2026-12-07 03:24:49', 'user', NULL),
(19, 'jesa', '$2y$12$ck2UbI.vgADbLguHUNRVaO4PA8GI8cUmjAkqz03b7x.vixByk8RIm', 'ESPINELI, MA. JESA D.', 'Budget Office', '2026-12-07 03:27:05', 'user', NULL),
(20, 'ann', '$2y$12$/3yEoVeDL5NnqpawMHlUWuT7GTecYX.JCr6vBR7/GdSQ188W7w3wa', 'JURADO, ROBIE ANN E.', 'Budget Office', '2026-12-07 03:27:36', 'user', NULL),
(21, 'aidaisabel', '$2y$12$RwNlJJAz5tPUoil88G.s6OAJpt0yT.KFkJk5qAGgGy4oneEtlOyFm', 'GONZALES, AIDA ISABEL S.', 'Budget Office', '2026-12-07 03:28:22', 'user', NULL),
(22, 'Gemmac', '$2y$12$XU1nRE8IrTRPa4eMKBp8ge2Re1Qda/eFkV/nxc9DTKMd1/Qm3F7bK', 'CANTILADO, GEMMA M.', 'Admin Office', '2026-12-07 03:29:29', 'user', NULL),
(23, 'gemmag', '$2y$12$wR/WdnTsJAv98JXH05U3fOLP9rFOs8AN.Mfsq4wSNip2xiniLUEEC', 'GUBANTES, GEMMA C.', 'Pharmacy Office', '2026-12-07 03:30:03', 'user', NULL),
(24, 'junmar', '$2y$12$Pryq0eWuVyBaKLLoUOH3t..CZ.rMsQSQE7KTmAoTtzgb7Lp.2vvHG', 'AGUDO, JUN MAR B.', 'HR Office', '2026-12-07 03:39:37', 'user', NULL);

--
-- Indexes for dumped tables
--

--
-- Indexes for table `activity_logs`
--
ALTER TABLE `activity_logs`
  ADD PRIMARY KEY (`id`),
  ADD KEY `fk_log_document` (`document_id`);

--
-- Indexes for table `chat_messages`
--
ALTER TABLE `chat_messages`
  ADD PRIMARY KEY (`id`),
  ADD KEY `idx_chat_sender_recipient` (`sender_id`,`recipient_id`,`id`),
  ADD KEY `idx_chat_recipient_unread` (`recipient_id`,`sender_id`,`read_at`);

--
-- Indexes for table `documents`
--
ALTER TABLE `documents`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `code` (`code`),
  ADD KEY `idx_documents_module` (`module_name`),
  ADD KEY `idx_documents_code` (`code`);

--
-- Indexes for table `document_types`
--
ALTER TABLE `document_types`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `name` (`name`);

--
-- Indexes for table `login_attempts`
--
ALTER TABLE `login_attempts`
  ADD PRIMARY KEY (`attempt_key`);

--
-- Indexes for table `offices`
--
ALTER TABLE `offices`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `name` (`name`);

--
-- Indexes for table `users`
--
ALTER TABLE `users`
  ADD PRIMARY KEY (`id`),
  ADD UNIQUE KEY `username` (`username`);

--
-- AUTO_INCREMENT for dumped tables
--

--
-- AUTO_INCREMENT for table `activity_logs`
--
ALTER TABLE `activity_logs`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=118;

--
-- AUTO_INCREMENT for table `chat_messages`
--
ALTER TABLE `chat_messages`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT;

--
-- AUTO_INCREMENT for table `documents`
--
ALTER TABLE `documents`
  MODIFY `id` bigint(20) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=56;

--
-- AUTO_INCREMENT for table `document_types`
--
ALTER TABLE `document_types`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=15;

--
-- AUTO_INCREMENT for table `offices`
--
ALTER TABLE `offices`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=727;

--
-- AUTO_INCREMENT for table `users`
--
ALTER TABLE `users`
  MODIFY `id` int(10) UNSIGNED NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=25;

--
-- Constraints for dumped tables
--

--
-- Constraints for table `activity_logs`
--
ALTER TABLE `activity_logs`
  ADD CONSTRAINT `fk_log_document` FOREIGN KEY (`document_id`) REFERENCES `documents` (`id`) ON DELETE SET NULL;

--
-- Constraints for table `chat_messages`
--
ALTER TABLE `chat_messages`
  ADD CONSTRAINT `fk_chat_recipient` FOREIGN KEY (`recipient_id`) REFERENCES `users` (`id`) ON DELETE CASCADE,
  ADD CONSTRAINT `fk_chat_sender` FOREIGN KEY (`sender_id`) REFERENCES `users` (`id`) ON DELETE CASCADE;
COMMIT;

/*!40101 SET CHARACTER_SET_CLIENT=@OLD_CHARACTER_SET_CLIENT */;
/*!40101 SET CHARACTER_SET_RESULTS=@OLD_CHARACTER_SET_RESULTS */;
/*!40101 SET COLLATION_CONNECTION=@OLD_COLLATION_CONNECTION */;
