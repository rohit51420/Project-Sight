CREATE TABLE IF NOT EXISTS workspace_lock (id INT PRIMARY KEY);
INSERT IGNORE INTO workspace_lock VALUES (1);

CREATE TABLE IF NOT EXISTS users (
  id CHAR(36) PRIMARY KEY,
  `name` VARCHAR(250) NOT NULL,
  `email` VARCHAR(254) NOT NULL,
  `organization` TEXT NOT NULL,
  `alerts` BOOLEAN NOT NULL,
  `demo` BOOLEAN,
  `hash` VARCHAR(250),
  `version` INT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  UNIQUE (email)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tenders (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `reference` VARCHAR(80) NOT NULL,
  `title` VARCHAR(250) NOT NULL,
  `authority` VARCHAR(250) NOT NULL,
  `department` TEXT NOT NULL,
  `location` VARCHAR(250) NOT NULL,
  `value` DECIMAL(18,2) NOT NULL,
  `deadline` DATE NOT NULL,
  `opening_date` DATE,
  `type` VARCHAR(250) NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `assignee` TEXT NOT NULL,
  `scope` TEXT NOT NULL,
  `notes` TEXT NOT NULL,
  `demo` BOOLEAN,
  `rates` JSON,
  `decision` JSON,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (user_id,reference),
  INDEX (user_id,status,deadline)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS tender_documents (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `type` VARCHAR(250) NOT NULL,
  `extension` VARCHAR(250) NOT NULL,
  `size` INT NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `content` LONGTEXT NOT NULL,
  `analysis` JSON,
  `error` TEXT,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS boq_items (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `category` VARCHAR(250) NOT NULL,
  `description` TEXT NOT NULL,
  `unit` VARCHAR(250) NOT NULL,
  `quantity` DECIMAL(18,2) NOT NULL,
  `rate` DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT,
  CHECK (quantity > 0 AND rate >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS compliance_requirements (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `category` VARCHAR(250) NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `document` TEXT NOT NULL,
  `missing_document` TEXT NOT NULL,
  `priority` VARCHAR(250) NOT NULL,
  `expiry` DATE,
  `remarks` TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS risk_assessments (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `risks` JSON NOT NULL,
  `level` VARCHAR(250) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT,
  UNIQUE (tender_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS quotations (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `client` VARCHAR(250) NOT NULL,
  `project` VARCHAR(250) NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `terms` TEXT NOT NULL,
  `rates` JSON NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT,
  UNIQUE (tender_id)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS quotation_items (
  id CHAR(36) PRIMARY KEY,
  quotation_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `category` VARCHAR(250) NOT NULL,
  `description` TEXT NOT NULL,
  `unit` VARCHAR(250) NOT NULL,
  `quantity` DECIMAL(18,2) NOT NULL,
  `rate` DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (quotation_id) REFERENCES quotations(id) ON DELETE RESTRICT,
  CHECK (quantity > 0 AND rate >= 0)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS projects (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `client` VARCHAR(250) NOT NULL,
  `start` DATE NOT NULL,
  `end` DATE NOT NULL,
  `budget` DECIMAL(18,2) NOT NULL,
  `estimated` DECIMAL(18,2) NOT NULL,
  `actual` DECIMAL(18,2) NOT NULL,
  `manager` VARCHAR(250) NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `progress` DECIMAL(18,2) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT,
  UNIQUE (tender_id),
  CHECK (progress BETWEEN 0 AND 100)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_tasks (
  id CHAR(36) PRIMARY KEY,
  project_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `assignee` VARCHAR(250) NOT NULL,
  `start` DATE NOT NULL,
  `due` DATE NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  `priority` VARCHAR(250) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS project_milestones (
  id CHAR(36) PRIMARY KEY,
  project_id CHAR(36) NOT NULL,
  `name` VARCHAR(250) NOT NULL,
  `due` DATE NOT NULL,
  `status` VARCHAR(250) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS notifications (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `key` VARCHAR(250) NOT NULL,
  `priority` VARCHAR(250) NOT NULL,
  `link` VARCHAR(250) NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (user_id,`key`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS activity (
  id CHAR(36) PRIMARY KEY,
  tender_id CHAR(36) NOT NULL,
  `message` TEXT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (tender_id) REFERENCES tenders(id) ON DELETE RESTRICT
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS password_resets (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `digest` VARCHAR(250) NOT NULL,
  `expires` BIGINT NOT NULL,
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE RESTRICT,
  UNIQUE (digest)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE IF NOT EXISTS sessions (
  id CHAR(36) PRIMARY KEY,
  user_id CHAR(36) NOT NULL,
  `expires` BIGINT NOT NULL,
  `revoked_at` DATETIME(3),
  created_at DATETIME(3) NOT NULL,
  updated_at DATETIME(3) NOT NULL,
  created_by CHAR(36),
  updated_by CHAR(36),
  FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX (user_id,expires)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
