ALTER TABLE users ADD COLUMN IF NOT EXISTS verification_status ENUM('unverified','pending','approved','rejected') NOT NULL DEFAULT 'unverified';
ALTER TABLE users ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT NULL;
ALTER TABLE verification_documents ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT NULL;
UPDATE users SET verification_status='approved' WHERE is_verified=1;
UPDATE users u SET verification_status='pending' WHERE u.is_verified=0 AND EXISTS (SELECT 1 FROM verification_documents v WHERE v.uid=u.uid AND v.status='pending');
UPDATE users u SET verification_status='rejected' WHERE u.is_verified=0 AND u.verification_status='unverified' AND EXISTS (SELECT 1 FROM verification_documents v WHERE v.uid=u.uid AND v.status='rejected');
