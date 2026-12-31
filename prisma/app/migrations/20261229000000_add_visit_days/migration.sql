CREATE TABLE `visit_days` (
    `user_id` INTEGER NOT NULL,
    `date` CHAR(10) NOT NULL,
    PRIMARY KEY (`user_id`, `date`),
    CONSTRAINT `visit_days_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE CASCADE ON UPDATE CASCADE
) DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
