-- AlterTable
ALTER TABLE `mushaf_access_grants` ADD COLUMN `updated_at` DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3);

-- CreateIndex
CREATE INDEX `mushaf_access_grants_viewer_user_idx` ON `mushaf_access_grants`(`viewer_user`);

-- CreateIndex
CREATE INDEX `mushaf_access_grants_owner_user_created_at_idx` ON `mushaf_access_grants`(`owner_user`, `created_at`);

-- CreateIndex
CREATE INDEX `mushaf_share_codes_owner_user_redeemed_at_created_at_idx` ON `mushaf_share_codes`(`owner_user`, `redeemed_at`, `created_at`);
