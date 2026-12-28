-- AlterTable
ALTER TABLE `mushaf_access_grants` ADD COLUMN `permissions` JSON NULL;

-- AlterTable
ALTER TABLE `mushaf_share_codes` ADD COLUMN `permissions` JSON NULL;
