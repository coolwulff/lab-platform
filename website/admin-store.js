const fs = require('fs');
const path = require('path');
const bcrypt = require('bcrypt');
const { DatabaseSync } = require('node:sqlite');

// 管理员表只保存用户名和密码哈希；数据库不放在静态资源目录中。
module.exports = function createAdminStore() {
  const dataDirectory = path.join(__dirname, 'data');
  fs.mkdirSync(dataDirectory, { recursive: true });
  const database = new DatabaseSync(path.join(dataDirectory, 'admins.sqlite'));

  try {
    database.exec(`
      PRAGMA busy_timeout = 5000;
      CREATE TABLE IF NOT EXISTS admins (
        username TEXT PRIMARY KEY NOT NULL,
        password TEXT NOT NULL
      );
    `);

    // 在事务中初始化，且只在没有任何管理员时生成默认账号。
    database.exec('BEGIN IMMEDIATE');
    try {
      const { count } = database.prepare('SELECT COUNT(*) AS count FROM admins').get();
      if (count === 0) {
        const passwordHash = bcrypt.hashSync('123456', 10);
        database.prepare('INSERT INTO admins (username, password) VALUES (?, ?)')
          .run('admin', passwordHash);
        console.log('已初始化默认管理员：admin');
      }
      database.exec('COMMIT');
    } catch (error) {
      database.exec('ROLLBACK');
      throw error;
    }

    const findAdmin = database.prepare('SELECT username, password FROM admins WHERE username = ?');
    const insertAdmin = database.prepare(`
      INSERT INTO admins (username, password) VALUES (?, ?)
      ON CONFLICT(username) DO NOTHING
    `);
    const updatePassword = database.prepare(`
      UPDATE admins SET password = ? WHERE username = ? AND password = ?
    `);
    const listAdmins = database.prepare('SELECT username FROM admins ORDER BY username');
    const countAdmins = database.prepare('SELECT COUNT(*) AS count FROM admins');
    const deleteAdmin = database.prepare('DELETE FROM admins WHERE username = ?');

    return {
      list() {
        return listAdmins.all();
      },
      find(username) {
        return findAdmin.get(username);
      },
      add(username, passwordHash) {
        return insertAdmin.run(username, passwordHash).changes > 0;
      },
      changePassword(username, oldHash, newHash) {
        return updatePassword.run(newHash, username, oldHash).changes > 0;
      },
      remove(username, currentUsername) {
        // 检查和删除放在同一事务中，避免并发删除导致管理员表为空。
        database.exec('BEGIN IMMEDIATE');
        try {
          let result;
          if (!findAdmin.get(username)) {
            result = 'not-found';
          } else if (username === currentUsername) {
            result = 'current-admin';
          } else if (countAdmins.get().count <= 1) {
            result = 'last-admin';
          } else {
            deleteAdmin.run(username);
            result = 'deleted';
          }
          database.exec('COMMIT');
          return result;
        } catch (error) {
          database.exec('ROLLBACK');
          throw error;
        }
      },
      close() {
        database.close();
      }
    };
  } catch (error) {
    database.close();
    throw error;
  }
};
