-- Separate database for automated tests, so tests never touch real data.
CREATE DATABASE IF NOT EXISTS fitverse_test CHARACTER SET utf8mb4 COLLATE utf8mb4_0900_ai_ci;
GRANT ALL PRIVILEGES ON fitverse_test.* TO 'fitverse'@'%';
FLUSH PRIVILEGES;
