const express = require('express');
const multer = require('multer');
const path = require('path');
const fs = require('fs');
const bodyParser = require('body-parser');
const setupAdminAuth = require('./admin-auth');
const setupSiteSettings = require('./site-settings');
const cors = require('cors');

const app = express();
const PORT = 3000;

// 中间件
app.use(cors());
app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: true }));

// 请求日志中间件（仅用于调试）
app.use((req, res, next) => {
  if (req.path.startsWith('/api/')) {
    console.log('API请求:', req.method, req.path);
  }
  next();
});

// 确保必要的目录存在
const dirs = ['public', 'subsites', 'data', 'uploads'];
dirs.forEach(dir => {
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
});

// 子网站数据仍使用原有的JSON文件。
const SUBSITES_FILE = path.join(__dirname, 'data', 'subsites.json');

function initData() {
  if (!fs.existsSync(SUBSITES_FILE)) {
    fs.writeFileSync(SUBSITES_FILE, JSON.stringify([], null, 2));
  }
}

initData();
const requireAdmin = setupAdminAuth(app);
setupSiteSettings(app, requireAdmin);

// 先由网站设置模块生成带有当前标题的页面，再提供其他静态资源。
app.use(express.static('public'));
app.use('/subsites', express.static('subsites'));

// 读取子网站列表
function getSubsites() {
  try {
    return JSON.parse(fs.readFileSync(SUBSITES_FILE, 'utf8'));
  } catch (e) {
    return [];
  }
}

// 保存子网站列表
function saveSubsites(subsites) {
  fs.writeFileSync(SUBSITES_FILE, JSON.stringify(subsites, null, 2));
}

// 配置multer用于文件上传（保持文件夹结构）
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    try {
      const uploadPath = path.join(__dirname, 'uploads');
      if (!fs.existsSync(uploadPath)) {
        fs.mkdirSync(uploadPath, { recursive: true });
      }
      console.log('文件目标目录:', uploadPath);
      cb(null, uploadPath);
    } catch (error) {
      console.error('创建上传目录失败:', error);
      cb(error);
    }
  },
  filename: function (req, file, cb) {
    try {
      // 使用时间戳+随机字符串避免冲突
      const timestamp = Date.now();
      const random = Math.random().toString(36).substring(2, 9);
      const ext = path.extname(file.originalname);
      const name = path.basename(file.originalname, ext);
      // 清理文件名中的特殊字符
      const safeName = name.replace(/[^a-zA-Z0-9\u4e00-\u9fa5]/g, '_').substring(0, 50);
      const uniqueName = `${timestamp}-${random}-${safeName}${ext}`;
      console.log('文件保存为:', uniqueName, '原始名:', file.originalname);
      cb(null, uniqueName);
    } catch (error) {
      console.error('生成文件名失败:', error);
      cb(error);
    }
  }
});

const upload = multer({ 
  storage: storage,
  // 处理文件名冲突
  fileFilter: (req, file, cb) => {
    console.log('文件过滤器检查:', file.fieldname, file.originalname, file.mimetype);
    // 允许所有文件
    cb(null, true);
  },
  // 确保所有字段都被处理
  preservePath: false
});

// 上传子网站文件夹 - 添加错误处理
app.post('/api/upload-subsite', requireAdmin, (req, res, next) => {
  console.log('=== 收到POST请求 ===');
  console.log('时间:', new Date().toISOString());
  console.log('Content-Type:', req.headers['content-type']);
  console.log('Content-Length:', req.headers['content-length']);
  
  // 设置超时
  const timeout = setTimeout(() => {
    if (!res.headersSent) {
      console.error('请求超时');
      res.status(500).json({ success: false, message: '上传超时' });
    }
  }, 300000); // 5分钟
  
  // 使用multer中间件，并处理错误
  const multerMiddleware = upload.array('files');
  
  console.log('开始调用multer中间件...');
  
  let multerCallbackCalled = false;
  let requestEnded = false;
  
  // 监听请求事件
  req.on('data', (chunk) => {
    console.log('收到数据块，大小:', chunk.length);
  });
  
  req.on('end', () => {
    console.log('请求数据流结束');
    requestEnded = true;
    
    // 如果请求结束但multer回调还没调用，等待一小段时间
    setTimeout(() => {
      if (!multerCallbackCalled && !res.headersSent) {
        console.log('Multer回调超时，手动处理文件');
        // 手动处理文件
        if (req.files && req.files.length > 0) {
          handleUpload(req, res).catch(err => {
            console.error('手动处理上传时出错:', err);
            if (!res.headersSent) {
              res.status(500).json({ 
                success: false, 
                message: `上传处理失败: ${err.message}` 
              });
            }
          });
        } else {
          res.json({ success: false, message: '没有上传文件' });
        }
      }
    }, 1000); // 等待1秒
  });
  
  req.on('close', () => {
    console.log('请求连接关闭');
  });
  
  req.on('error', (err) => {
    console.error('请求错误:', err);
    clearTimeout(timeout);
    if (!res.headersSent) {
      res.status(500).json({ success: false, message: '请求错误: ' + err.message });
    }
  });
  
  multerMiddleware(req, res, (err) => {
    multerCallbackCalled = true;
    console.log('Multer回调被调用! err:', err ? err.message : 'null');
    clearTimeout(timeout);
    
    if (err) {
      console.error('Multer错误:', err);
      console.error('错误类型:', err.code);
      console.error('错误消息:', err.message);
      console.error('错误堆栈:', err.stack);
      
      // 根据错误类型返回不同的消息
      let errorMessage = '文件上传失败';
      if (err.code === 'LIMIT_UNEXPECTED_FILE') {
        errorMessage = '不支持的文件字段';
      }
      
      if (!res.headersSent) {
        return res.status(400).json({ 
          success: false, 
          message: errorMessage,
          error: err.message 
        });
      }
      return;
    }
    
    console.log('Multer处理完成');
    console.log('req.files:', req.files ? req.files.length : 'undefined');
    if (req.files && req.files.length > 0) {
      console.log('第一个文件:', {
        originalname: req.files[0].originalname,
        size: req.files[0].size,
        path: req.files[0].path
      });
    }
    console.log('req.body keys:', Object.keys(req.body || {}));
    console.log('req.body.pathMap存在:', !!req.body.pathMap);
    
    // 立即发送响应，避免等待文件处理
    if (!req.files || req.files.length === 0) {
      console.error('没有上传文件');
      return res.json({ success: false, message: '没有上传文件' });
    }
    
    // 继续处理
    console.log('开始调用handleUpload...');
    handleUpload(req, res).catch(err => {
      console.error('处理上传时出错:', err);
      console.error('错误堆栈:', err.stack);
      if (!res.headersSent) {
        res.status(500).json({ 
          success: false, 
          message: `上传处理失败: ${err.message}` 
        });
      }
    });
  });
});

// 处理上传的函数
async function handleUpload(req, res) {
  console.log('=== 开始处理上传 ===');
  console.log('时间:', new Date().toISOString());
  
  // 确保响应一定会发送
  const sendResponse = (data) => {
    if (!res.headersSent) {
      console.log('发送响应:', JSON.stringify(data));
      res.json(data);
    } else {
      console.log('响应已发送，跳过');
    }
  };
  
  try {
    // 立即检查文件
    if (!req.files || req.files.length === 0) {
      console.error('没有上传文件');
      return sendResponse({ success: false, message: '没有上传文件' });
    }
    
    console.log('文件数量:', req.files.length);
    console.log('请求体键:', Object.keys(req.body || {}));
    console.log('第一个文件信息:', {
      originalname: req.files[0].originalname,
      size: req.files[0].size,
      path: req.files[0].path
    });
    
    const uploadId = Date.now().toString();
    const subsiteDir = path.join(__dirname, 'subsites', uploadId);
    
    // 确保目录存在
    if (!fs.existsSync(subsiteDir)) {
      fs.mkdirSync(subsiteDir, { recursive: true });
    }
    
    let successCount = 0;
    let errorCount = 0;
    const errors = [];
    
    // 解析路径映射
    let pathMap = {};
    if (req.body && req.body.pathMap) {
      try {
        let pathMapValue = req.body.pathMap;
        if (Array.isArray(pathMapValue)) {
          pathMapValue = pathMapValue[0];
        }
        if (typeof pathMapValue === 'string') {
          pathMap = JSON.parse(pathMapValue);
        } else {
          pathMap = pathMapValue;
        }
        console.log('路径映射解析成功，包含', Object.keys(pathMap).length, '个路径');
      } catch (e) {
        console.error('解析路径映射失败:', e);
      }
    }
    
    // 处理文件 - 使用Promise确保所有文件处理完成
    const filePromises = req.files.map((file, index) => {
      return new Promise((resolve) => {
        try {
          // 尝试从路径映射中获取相对路径
          let relativePath = file.originalname;
          
          if (pathMap[index]) {
            relativePath = pathMap[index];
          }
          
          // 确保路径安全
          relativePath = relativePath.replace(/\.\./g, '').replace(/^\//, '').replace(/\\/g, '/');
          
          if (!relativePath || relativePath === '') {
            relativePath = file.originalname;
          }
          
          const destPath = path.join(subsiteDir, relativePath);
          const destDir = path.dirname(destPath);
          
          // 确保目标目录存在
          if (!fs.existsSync(destDir)) {
            fs.mkdirSync(destDir, { recursive: true });
          }
          
          // 检查源文件是否存在
          if (!fs.existsSync(file.path)) {
            throw new Error(`源文件不存在: ${file.path}`);
          }
          
          // 如果目标文件已存在，先删除
          if (fs.existsSync(destPath)) {
            fs.unlinkSync(destPath);
          }
          
          // 移动文件
          fs.renameSync(file.path, destPath);
          successCount++;
          console.log(`✓ [${index + 1}/${req.files.length}] ${relativePath}`);
          resolve({ success: true });
        } catch (error) {
          errorCount++;
          const errorMsg = `文件 ${file.originalname} 处理失败: ${error.message}`;
          errors.push(errorMsg);
          console.error(`✗ [${index + 1}/${req.files.length}] ${errorMsg}`);
          resolve({ success: false, error: errorMsg });
        }
      });
    });
    
    // 等待所有文件处理完成
    await Promise.all(filePromises);
    
    console.log('=== 文件处理完成 ===');
    console.log(`成功: ${successCount}, 失败: ${errorCount}`);
    
    if (errorCount > 0 && successCount === 0) {
      // 如果所有文件都失败，删除创建的目录
      if (fs.existsSync(subsiteDir)) {
        deleteDirectory(subsiteDir);
      }
      return sendResponse({ 
        success: false, 
        message: `所有文件上传失败。错误: ${errors.slice(0, 3).join('; ')}` 
      });
    }
    
    const message = successCount > 0 
      ? `成功上传 ${successCount} 个文件${errorCount > 0 ? `，${errorCount} 个文件失败` : ''}`
      : '文件上传失败';
    
    console.log('准备发送响应...');
    const response = { 
      success: successCount > 0, 
      uploadId: uploadId, 
      message: message,
      successCount: successCount,
      errorCount: errorCount
    };
    
    sendResponse(response);
    console.log('响应发送完成');
    
  } catch (error) {
    console.error('上传处理出错:', error);
    console.error('错误堆栈:', error.stack);
    sendResponse({ success: false, message: `上传失败: ${error.message}` });
  }
}

// 保存子网站信息
app.post('/api/save-subsite', requireAdmin, (req, res) => {
  const { uploadId, name, defaultPage, grade } = req.body;
  
  if (!uploadId || !name || !defaultPage || !grade) {
    return res.json({ success: false, message: '缺少必要信息' });
  }
  
  const subsiteDir = path.join(__dirname, 'subsites', uploadId);
  if (!fs.existsSync(subsiteDir)) {
    return res.json({ success: false, message: '上传的文件夹不存在' });
  }
  
  // 自动检测defaultPage的实际路径
  let actualDefaultPage = defaultPage;
  
  // 如果defaultPage只是文件名，尝试查找实际路径
  if (!defaultPage.includes('/') && !defaultPage.includes('\\')) {
    // 递归查找文件
    function findFile(dir, filename) {
      const files = fs.readdirSync(dir);
      
      for (const file of files) {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        
        if (stat.isDirectory()) {
          const found = findFile(filePath, filename);
          if (found) {
            // 返回相对于subsiteDir的路径
            return path.relative(subsiteDir, found).replace(/\\/g, '/');
          }
        } else if (file === filename) {
          return filePath;
        }
      }
      return null;
    }
    
    const foundPath = findFile(subsiteDir, defaultPage);
    if (foundPath) {
      actualDefaultPage = foundPath;
      console.log(`自动检测到文件路径: ${defaultPage} -> ${actualDefaultPage}`);
    }
  }
  
  // 确保路径使用正斜杠
  actualDefaultPage = actualDefaultPage.replace(/\\/g, '/');
  
  const subsites = getSubsites();
  const newSubsite = {
    id: uploadId,
    name: name,
    defaultPage: actualDefaultPage,
    grade: grade,
    visible: true, // 默认在主页显示
    createTime: new Date().toISOString()
  };
  
  subsites.push(newSubsite);
  saveSubsites(subsites);
  
  res.json({ success: true, message: '子网站保存成功' });
});

// 获取所有子网站
app.get('/api/subsites', (req, res) => {
  const subsites = getSubsites();
  // 按order字段排序，如果没有order则按创建时间排序
  subsites.sort((a, b) => {
    if (a.order !== undefined && b.order !== undefined) {
      return a.order - b.order;
    }
    if (a.order !== undefined) return -1;
    if (b.order !== undefined) return 1;
    return new Date(a.createTime) - new Date(b.createTime);
  });
  res.json(subsites);
});

// 调换子网站位置 - 必须在删除路由之前定义
app.post('/api/subsites/:id/move', requireAdmin, (req, res) => {
  console.log('=== Move路由被调用 ===');
  console.log('路径:', req.path);
  console.log('方法:', req.method);
  console.log('参数:', req.params);
  
  try {
    const { id } = req.params;
    const { direction } = req.body;
    
    console.log('移动请求:', id, direction);
    
    if (direction !== 'up' && direction !== 'down') {
      return res.json({ success: false, message: '无效的方向' });
    }
    
    const subsites = getSubsites();
    console.log('当前子网站数量:', subsites.length);
    
    // 初始化order字段
    subsites.forEach((s, i) => {
      if (s.order === undefined) {
        s.order = i;
      }
    });
    
    // 排序
    subsites.sort((a, b) => {
      if (a.order !== undefined && b.order !== undefined) {
        return a.order - b.order;
      }
      if (a.order !== undefined) return -1;
      if (b.order !== undefined) return 1;
      return 0;
    });
    
    // 重新规范化order值，确保每个元素的order值唯一且连续（与排序后的索引对应）
    subsites.forEach((s, i) => {
      s.order = i;
    });
    
    // 找到当前项，并在同一年级的列表中定位相邻项。
    // 管理后台按年级筛选显示，不能与其它年级的条目交换，否则一次点击可能不会改变当前筛选列表的顺序。
    const currentIndex = subsites.findIndex(s => s.id === id);
    console.log('当前索引:', currentIndex);
    
    if (currentIndex === -1) {
      return res.json({ success: false, message: '子网站不存在' });
    }
    
    const currentSubsite = subsites[currentIndex];
    let newIndex = -1;

    if (direction === 'up') {
      for (let i = currentIndex - 1; i >= 0; i--) {
        if (subsites[i].grade === currentSubsite.grade) {
          newIndex = i;
          break;
        }
      }
    } else {
      for (let i = currentIndex + 1; i < subsites.length; i++) {
        if (subsites[i].grade === currentSubsite.grade) {
          newIndex = i;
          break;
        }
      }
    }

    console.log('同年级目标索引:', newIndex);
    
    if (newIndex === -1) {
      return res.json({ success: false, message: '无法移动' });
    }
    
    // 直接交换数组元素，而不是只交换order值
    const temp = subsites[currentIndex];
    subsites[currentIndex] = subsites[newIndex];
    subsites[newIndex] = temp;
    
    // 交换后，重新规范化所有order值，确保与数组索引对应
    subsites.forEach((s, i) => {
      s.order = i;
    });
    
    console.log('交换后的索引:', currentIndex, '<->', newIndex);
    console.log('交换后的order:', subsites[currentIndex].order, '<->', subsites[newIndex].order);
    
    saveSubsites(subsites);
    
    res.json({ success: true, message: '位置已调换' });
  } catch (error) {
    console.error('移动子网站错误:', error);
    res.json({ success: false, message: `移动失败: ${error.message}` });
  }
});

// 更新子网站信息
app.put('/api/subsites/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const { name, defaultPage, grade, visible } = req.body;
  
  if (!name || !defaultPage || !grade) {
    return res.json({ success: false, message: '缺少必要信息' });
  }
  
  const subsites = getSubsites();
  const index = subsites.findIndex(s => s.id === id);
  
  if (index === -1) {
    return res.json({ success: false, message: '子网站不存在' });
  }
  
  // 如果defaultPage只是文件名，尝试查找实际路径
  let actualDefaultPage = defaultPage;
  const subsiteDir = path.join(__dirname, 'subsites', id);
  
  if (fs.existsSync(subsiteDir) && !defaultPage.includes('/') && !defaultPage.includes('\\')) {
    // 递归查找文件
    function findFile(dir, filename) {
      const files = fs.readdirSync(dir);
      
      for (const file of files) {
        const filePath = path.join(dir, file);
        const stat = fs.statSync(filePath);
        
        if (stat.isDirectory()) {
          const found = findFile(filePath, filename);
          if (found) {
            return path.relative(subsiteDir, found).replace(/\\/g, '/');
          }
        } else if (file === filename) {
          return filePath;
        }
      }
      return null;
    }
    
    const foundPath = findFile(subsiteDir, defaultPage);
    if (foundPath) {
      actualDefaultPage = foundPath.replace(/\\/g, '/');
    }
  } else {
    actualDefaultPage = defaultPage.replace(/\\/g, '/');
  }
  
  // 更新信息
  subsites[index].name = name;
  subsites[index].defaultPage = actualDefaultPage;
  subsites[index].grade = grade;
  // visible字段：如果传入了false则设为false，否则设为true
  subsites[index].visible = visible === false ? false : true;
  
  saveSubsites(subsites);
  
  res.json({ success: true, message: '子网站信息更新成功' });
});

// 删除子网站
app.delete('/api/subsites/:id', requireAdmin, (req, res) => {
  const { id } = req.params;
  const subsites = getSubsites();
  const index = subsites.findIndex(s => s.id === id);
  
  if (index === -1) {
    return res.json({ success: false, message: '子网站不存在' });
  }
  
  // 删除文件夹
  const subsiteDir = path.join(__dirname, 'subsites', id);
  if (fs.existsSync(subsiteDir)) {
    deleteDirectory(subsiteDir);
  }
  
  // 从列表中删除
  subsites.splice(index, 1);
  saveSubsites(subsites);
  
  res.json({ success: true, message: '子网站删除成功' });
});

// 删除目录的辅助函数（兼容旧版本Node.js）
function deleteDirectory(dirPath) {
  if (!fs.existsSync(dirPath)) {
    return;
  }
  
  try {
    const files = fs.readdirSync(dirPath);
    
    for (const file of files) {
      const filePath = path.join(dirPath, file);
      const stat = fs.statSync(filePath);
      
      if (stat.isDirectory()) {
        deleteDirectory(filePath); // 递归删除子目录
      } else {
        fs.unlinkSync(filePath); // 删除文件
      }
    }
    
    fs.rmdirSync(dirPath); // 删除空目录
  } catch (error) {
    console.error('删除目录失败:', dirPath, error);
    throw error;
  }
}

// 全局错误处理
app.use((err, req, res, next) => {
  console.error('全局错误处理器捕获到错误:', err);
  console.error('错误堆栈:', err.stack);
  if (!res.headersSent) {
    res.status(500).json({ 
      success: false, 
      message: `服务器错误: ${err.message}` 
    });
  }
});

// 处理未捕获的异常
process.on('uncaughtException', (err) => {
  console.error('未捕获的异常:', err);
  console.error('错误堆栈:', err.stack);
});

process.on('unhandledRejection', (reason, promise) => {
  console.error('未处理的Promise拒绝:', reason);
});

// 启动服务器
app.listen(PORT, () => {
  console.log(`服务器运行在 http://localhost:${PORT}`);
  console.log('服务器已启动，等待请求...');
});

