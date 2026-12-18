/* 辰光 Agent 静态原型交互脚本：导航、视角切换、弹窗、标签页、表单模拟、验证码绘制 */
(function () {
  'use strict';

  var OPERATOR_PERMS = [
    'user:list', 'role:list', 'permission:list', 'provider:list',
    'model:list', 'prompt:list', 'knowledge:list', 'tool:list', 'agent:list'
  ];

  var ICONS = {
    check: '<path d="M5 12l4 4L19 6"/>',
    info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
    alert: '<path d="M12 3l10 18H2z"/><path d="M12 9v5M12 17h.01"/>'
  };

  function iconSvg(name) {
    return '<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + (ICONS[name] || ICONS.info) + '</svg>';
  }

  function showToast(message, tone) {
    var root = document.getElementById('toast-root');
    if (!root) return;
    var el = document.createElement('div');
    el.className = 'toast' + (tone === 'warn' ? ' toast-warn' : '');
    el.setAttribute('role', 'status');
    el.innerHTML = iconSvg(tone === 'warn' ? 'alert' : 'check') + '<span></span>';
    el.querySelector('span').textContent = message;
    root.appendChild(el);
    window.setTimeout(function () {
      el.style.opacity = '0';
      el.style.transform = 'translateY(6px)';
      el.style.transition = 'opacity .18s ease, transform .18s ease';
      window.setTimeout(function () { el.remove(); }, 200);
    }, 2600);
  }

  function getStoredRole() {
    try { return window.sessionStorage.getItem('cg-role') || 'admin'; } catch (e) { return 'admin'; }
  }

  function setStoredRole(role) {
    try { window.sessionStorage.setItem('cg-role', role); } catch (e) { /* ignore */ }
  }

  function hasOperatorPermission(code) {
    return OPERATOR_PERMS.indexOf(code) !== -1;
  }

  function applyRole(role, silent) {
    var isOperator = role === 'operator';
    document.body.dataset.role = isOperator ? 'operator' : 'admin';

    document.querySelectorAll('[data-perm]').forEach(function (el) {
      var perms = (el.getAttribute('data-perm') || '').split(/\s+/).filter(Boolean);
      var allowed = !isOperator || perms.some(hasOperatorPermission);
      el.hidden = !allowed;
    });

    document.querySelectorAll('[data-menu-perm]').forEach(function (el) {
      var perms = (el.getAttribute('data-menu-perm') || '').split(/\s+/).filter(Boolean);
      var allowed = !isOperator || perms.some(hasOperatorPermission);
      el.hidden = !allowed;
    });

    var chip = document.querySelector('[data-action="toggle-role"]');
    if (chip) {
      var label = chip.querySelector('.role-chip-label');
      if (label) label.textContent = isOperator ? '运营人员视角' : '管理员视角';
      chip.setAttribute('aria-pressed', isOperator ? 'true' : 'false');
      chip.title = isOperator ? '当前为只读演示视角，点击切回管理员' : '当前为管理员视角，点击切换运营人员只读视角';
    }

    var nameEl = document.getElementById('side-user-name');
    var mailEl = document.getElementById('side-user-mail');
    var avatarEls = document.querySelectorAll('.sidebar-foot .avatar, .topbar .avatar-link .avatar');
    if (nameEl) nameEl.textContent = isOperator ? '运营人员' : '管理员';
    if (mailEl) mailEl.textContent = isOperator ? 'operator@example.com' : 'admin@example.com';
    avatarEls.forEach(function (a) { a.textContent = isOperator ? '运' : '管'; });

    var profileValues = isOperator ? {
      avatar: '运', name: '运营人员', email: 'operator@example.com',
      badgeRole: '运营人员', roleChip: 'operator 角色', permCount: '9',
      username: 'operator', userId: '2', roleText: '运营人员（operator）',
      lastLogin: '2026-12-18 08:40', firstLogin: '2026-06-02 09:30', permDesc: '运营人员拥有 9 项列表只读权限，写操作入口自动隐藏'
    } : {
      avatar: '管', name: '管理员', email: 'admin@example.com',
      badgeRole: '超级管理员', roleChip: 'admin 角色', permCount: '44',
      username: 'admin', userId: '1', roleText: '管理员（admin）',
      lastLogin: '2026-12-18 09:12', firstLogin: '2026-03-18 10:02', permDesc: '超级管理员自动拥有权限表中的全部权限'
    };
    document.querySelectorAll('[data-profile]').forEach(function (el) {
      var key = el.getAttribute('data-profile');
      if (key === 'perm-strip') {
        if (isOperator) {
          el.innerHTML = OPERATOR_PERMS.map(function (p) {
            return '<span class="chip chip--azure">' + p + '</span>';
          }).join('');
        } else if (el.getAttribute('data-admin-html')) {
          el.innerHTML = el.getAttribute('data-admin-html');
        }
        return;
      }
      if (profileValues[key] !== undefined) el.textContent = profileValues[key];
    });

    if (!silent) {
      showToast(isOperator ? '已切换为运营人员只读视角，写操作入口已隐藏' : '已切换回管理员视角，全部操作可用', isOperator ? 'warn' : 'success');
    }
  }

  function formatCaptcha(canvas, code) {
    var ctx = canvas.getContext('2d');
    var w = canvas.width;
    var h = canvas.height;
    ctx.clearRect(0, 0, w, h);
    var grad = ctx.createLinearGradient(0, 0, w, h);
    grad.addColorStop(0, '#eef7ff');
    grad.addColorStop(1, '#d7edff');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    for (var i = 0; i < 7; i++) {
      ctx.beginPath();
      ctx.strokeStyle = i % 2 === 0 ? 'rgba(21,101,216,.22)' : 'rgba(39,169,221,.28)';
      ctx.lineWidth = 1;
      ctx.moveTo(Math.random() * w, Math.random() * h);
      ctx.lineTo(Math.random() * w, Math.random() * h);
      ctx.stroke();
    }
    for (var d = 0; d < 28; d++) {
      ctx.beginPath();
      ctx.fillStyle = 'rgba(21,101,216,.20)';
      ctx.arc(Math.random() * w, Math.random() * h, 1.1, 0, Math.PI * 2);
      ctx.fill();
    }

    var colors = ['#0e4faf', '#1565d8', '#12897f', '#147a9e'];
    ctx.textBaseline = 'middle';
    for (var c = 0; c < code.length; c++) {
      ctx.save();
      var x = 18 + c * 27 + Math.random() * 4;
      var y = h / 2 + (Math.random() * 6 - 3);
      ctx.translate(x, y);
      ctx.rotate((Math.random() * 0.28 - 0.14));
      ctx.font = '700 25px Bahnschrift, "Segoe UI", sans-serif';
      ctx.fillStyle = colors[c % colors.length];
      ctx.fillText(code[c], -8, 0);
      ctx.restore();
    }
  }

  function generateCaptchaCode() {
    var chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    var out = '';
    for (var i = 0; i < 4; i++) {
      out += chars.charAt(Math.floor(Math.random() * chars.length));
    }
    return out;
  }

  function refreshCaptcha(showLoading) {
    var canvas = document.getElementById('captcha-canvas');
    if (!canvas) return;
    var btn = document.querySelector('[data-action="refresh-captcha"]');
    if (showLoading && btn) {
      btn.classList.add('is-loading');
      window.setTimeout(function () { btn.classList.remove('is-loading'); }, 320);
    }
    var code = generateCaptchaCode();
    canvas.dataset.code = code;
    formatCaptcha(canvas, code);
  }

  function closeOverlay(el) {
    if (!el) return;
    el.hidden = true;
  }

  function openOverlay(id) {
    var el = document.getElementById(id);
    if (!el) return;
    el.hidden = false;
    var focusable = el.querySelector('input:not([type="hidden"]), select, textarea, button');
    if (focusable) window.setTimeout(function () { focusable.focus(); }, 30);
  }

  function initNavigation() {
    document.querySelectorAll('.nav-group-head').forEach(function (head) {
      head.addEventListener('click', function () {
        var group = head.closest('.nav-group');
        if (!group) return;
        var collapsed = group.classList.toggle('is-collapsed');
        head.setAttribute('aria-expanded', collapsed ? 'false' : 'true');
      });
    });

    document.querySelectorAll('[data-search-table]').forEach(function (input) {
      var scope = input.closest('[data-table-scope]') || document;
      input.addEventListener('input', function () {
        var q = input.value.trim().toLowerCase();
        scope.querySelectorAll('[data-search-row]').forEach(function (row) {
          var text = row.textContent.toLowerCase();
          row.hidden = q !== '' && text.indexOf(q) === -1;
        });
      });
    });

    document.querySelectorAll('[data-status-filter]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var group = btn.closest('[data-filter-bar]');
        if (!group) return;
        group.querySelectorAll('[data-status-filter]').forEach(function (b) { b.classList.remove('is-active'); });
        btn.classList.add('is-active');
        var value = btn.getAttribute('data-status-filter');
        var scope = document.querySelector('[data-table-scope]') || document;
        scope.querySelectorAll('[data-status-row]').forEach(function (row) {
          var status = row.getAttribute('data-status-row') || '';
          row.hidden = value !== 'all' && status !== value;
        });
      });
    });
  }

  function initGlobalActions() {
    document.addEventListener('click', function (evt) {
      var openBtn = evt.target.closest('[data-open]');
      if (openBtn) {
        evt.preventDefault();
        openOverlay(openBtn.getAttribute('data-open'));
        return;
      }

      var closeBtn = evt.target.closest('[data-close]');
      if (closeBtn) {
        evt.preventDefault();
        var toastOnClose = closeBtn.getAttribute('data-toast');
        closeOverlay(closeBtn.closest('.modal, .drawer'));
        if (toastOnClose) showToast(toastOnClose, closeBtn.getAttribute('data-toast-tone') || 'success');
        return;
      }

      if (evt.target.classList && (evt.target.classList.contains('modal-backdrop') || evt.target.classList.contains('drawer-backdrop'))) {
        closeOverlay(evt.target.closest('.modal, .drawer'));
        return;
      }

      var toastBtn = evt.target.closest('[data-toast]');
      if (toastBtn) {
        evt.preventDefault();
        showToast(toastBtn.getAttribute('data-toast'), toastBtn.getAttribute('data-toast-tone') || 'success');
        return;
      }

      var roleBtn = evt.target.closest('[data-action="toggle-role"]');
      if (roleBtn) {
        var next = document.body.dataset.role === 'operator' ? 'admin' : 'operator';
        setStoredRole(next);
        applyRole(next, false);
        return;
      }

      var refreshBtn = evt.target.closest('[data-action="refresh-captcha"]');
      if (refreshBtn || (evt.target && evt.target.id === 'captcha-canvas')) {
        evt.preventDefault();
        refreshCaptcha(true);
        return;
      }

      var fillBtn = evt.target.closest('[data-action="fill-demo"]');
      if (fillBtn) {
        evt.preventDefault();
        var user = document.querySelector('[data-login-form] [name="username"]');
        var pass = document.querySelector('[data-login-form] [name="password"]');
        var code = document.querySelector('[data-login-form] [name="captcha"]');
        var canvas = document.getElementById('captcha-canvas');
        if (user) user.value = 'admin';
        if (pass) pass.value = '123456';
        if (code && canvas) code.value = (canvas.dataset.code || '').toLowerCase();
        showToast('已填入演示账号 admin / 123456');
        return;
      }

      var pwdToggle = evt.target.closest('[data-toggle-password]');
      if (pwdToggle) {
        evt.preventDefault();
        var targetId = pwdToggle.getAttribute('data-toggle-password');
        var input = document.getElementById(targetId);
        if (!input) return;
        var show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        pwdToggle.setAttribute('aria-pressed', show ? 'true' : 'false');
        pwdToggle.setAttribute('aria-label', show ? '隐藏密码' : '显示密码');
        return;
      }

      var copyBtn = evt.target.closest('[data-copy]');
      if (copyBtn) {
        evt.preventDefault();
        var text = copyBtn.getAttribute('data-copy') || '';
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(text).catch(function () { /* ignore */ });
        }
        showToast('已复制到剪贴板（原型模拟）');
        return;
      }

      var switchBtn = evt.target.closest('[data-action="toggle-switch"]');
      if (switchBtn) {
        evt.preventDefault();
        var checked = switchBtn.getAttribute('aria-checked') === 'true';
        switchBtn.setAttribute('aria-checked', checked ? 'false' : 'true');
        var label = switchBtn.getAttribute('data-switch-label');
        if (label) showToast(label + (checked ? '已停用' : '已启用'));
        return;
      }

      var runBtn = evt.target.closest('[data-action="run-test"]');
      if (runBtn) {
        evt.preventDefault();
        if (runBtn.classList.contains('is-loading')) return;
        runBtn.classList.add('is-loading');
        runBtn.disabled = true;
        var original = runBtn.innerHTML;
        window.setTimeout(function () {
          runBtn.classList.remove('is-loading');
          runBtn.disabled = false;
          runBtn.innerHTML = original;
          var targetId = runBtn.getAttribute('data-result-target');
          if (targetId) {
            var target = document.getElementById(targetId);
            if (target) target.hidden = false;
          }
          showToast(runBtn.getAttribute('data-result-toast') || '测试完成，已返回模拟结果');
        }, 680);
        return;
      }

      var uploadBtn = evt.target.closest('[data-action="mock-upload"]');
      if (uploadBtn) {
        evt.preventDefault();
        showToast('已选择文件 产品手册_2026.pdf（原型模拟上传）');
        return;
      }

      var convBtn = evt.target.closest('[data-action="open-conversation"]');
      if (convBtn) {
        evt.preventDefault();
        var drawer = document.getElementById('conversation-drawer');
        if (!drawer) return;
        ['conv-id', 'conv-agent', 'conv-user', 'conv-turns'].forEach(function (key) {
          var target = drawer.querySelector('[data-field="' + key + '"]');
          if (target && convBtn.getAttribute('data-' + key)) {
            target.textContent = convBtn.getAttribute('data-' + key);
          }
        });
        openOverlay('conversation-drawer');
        return;
      }

      var logout = evt.target.closest('[data-action="logout"]');
      if (logout) {
        try { window.sessionStorage.removeItem('cg-role'); } catch (e) { /* ignore */ }
      }
    });

    document.addEventListener('keydown', function (evt) {
      if (evt.key === 'Escape') {
        document.querySelectorAll('.modal:not([hidden]), .drawer:not([hidden])').forEach(function (el) {
          el.hidden = true;
        });
      }
    });
  }

  function initTabs() {
    document.querySelectorAll('[data-tabs]').forEach(function (wrap) {
      var buttons = wrap.querySelectorAll('.tab-btn[data-tab]');
      var panels = wrap.querySelectorAll('[data-panel]');
      function activate(name) {
        buttons.forEach(function (b) {
          var active = b.getAttribute('data-tab') === name;
          b.classList.toggle('is-active', active);
          b.setAttribute('aria-selected', active ? 'true' : 'false');
        });
        panels.forEach(function (p) {
          p.hidden = p.getAttribute('data-panel') !== name;
        });
      }
      buttons.forEach(function (b) {
        b.addEventListener('click', function () {
          var name = b.getAttribute('data-tab');
          activate(name);
          if (window.history && window.history.replaceState) {
            var url = new URL(window.location.href);
            url.searchParams.set('tab', name);
            window.history.replaceState({}, '', url.toString());
          }
        });
      });
      var params = new URLSearchParams(window.location.search);
      var initial = params.get('tab');
      if (initial && buttons.length) {
        var exists = Array.prototype.some.call(buttons, function (b) { return b.getAttribute('data-tab') === initial; });
        if (exists) activate(initial);
      }
    });
  }

  function initForms() {
    var loginForm = document.querySelector('[data-login-form]');
    if (loginForm) {
      refreshCaptcha(false);
      loginForm.addEventListener('submit', function (evt) {
        evt.preventDefault();
        var username = loginForm.querySelector('[name="username"]');
        var password = loginForm.querySelector('[name="password"]');
        var captcha = loginForm.querySelector('[name="captcha"]');
        var errorEl = loginForm.querySelector('[data-auth-error]');
        var canvas = document.getElementById('captcha-canvas');
        var msg = '';
        if (!username.value.trim() || !password.value) {
          msg = '请输入用户名和密码';
        } else if (!captcha.value.trim()) {
          msg = '请输入验证码';
        } else if (canvas && captcha.value.trim().toUpperCase() !== (canvas.dataset.code || '').toUpperCase()) {
          msg = '验证码错误，请重新输入';
        } else if (!((username.value.trim() === 'admin' || username.value.trim() === 'operator') && password.value === '123456')) {
          msg = '用户名或密码错误，演示账号为 admin / 123456 或 operator / 123456';
        }
        if (msg) {
          if (errorEl) {
            errorEl.hidden = false;
            errorEl.querySelector('span').textContent = msg;
          }
          if (msg.indexOf('验证码') !== -1) refreshCaptcha(false);
          return;
        }
        if (errorEl) errorEl.hidden = true;
        var submit = loginForm.querySelector('button[type="submit"]');
        if (submit) {
          submit.disabled = true;
          submit.classList.add('is-loading');
          var span = submit.querySelector('span');
          if (span) span.textContent = '正在进入控制台...';
        }
        window.setTimeout(function () {
          setStoredRole(username.value.trim() === 'operator' ? 'operator' : 'admin');
          window.location.href = 'index.html';
        }, 460);
      });
    }

    document.querySelectorAll('form[data-form]').forEach(function (form) {
      form.addEventListener('submit', function (evt) {
        evt.preventDefault();
        var kind = form.getAttribute('data-form');
        if (kind === 'password') {
          var oldPwd = form.querySelector('[name="old_password"]');
          var newPwd = form.querySelector('[name="new_password"]');
          var confirmPwd = form.querySelector('[name="confirm_password"]');
          var errorBox = form.querySelector('[data-form-error]');
          var message = '';
          if (!oldPwd.value || !newPwd.value || !confirmPwd.value) {
            message = '请完整填写原密码、新密码与确认密码';
          } else if (newPwd.value.length < 6 || newPwd.value.length > 32) {
            message = '新密码长度需为 6–32 位';
          } else if (newPwd.value === oldPwd.value) {
            message = '新密码不能与原密码相同';
          } else if (newPwd.value !== confirmPwd.value) {
            message = '两次输入的新密码不一致';
          }
          if (errorBox) {
            errorBox.hidden = !message;
            if (message) errorBox.querySelector('span').textContent = message;
          }
          if (message) {
            showToast(message, 'warn');
            return;
          }
          var successBox = document.getElementById('password-success');
          if (successBox) successBox.hidden = false;
          form.reset();
          showToast('密码已更新，原型演示中请重新登录');
          return;
        }
        var msg = form.getAttribute('data-success') || '已保存（原型演示）';
        var modal = form.closest('.modal');
        if (modal) modal.hidden = true;
        showToast(msg);
      });
    });

    var searchAll = document.querySelector('[data-search-all]');
    if (searchAll) {
      searchAll.addEventListener('keydown', function (evt) {
        if (evt.key === 'Enter' && searchAll.value.trim()) {
          evt.preventDefault();
          showToast('原型演示：已搜索「' + searchAll.value.trim() + '」');
        }
      });
    }
  }

  function initChat() {
    var chatForm = document.querySelector('[data-chat-form]');
    if (!chatForm) return;
    var body = document.getElementById('chat-body');
    var input = chatForm.querySelector('textarea');
    var sendBtn = chatForm.querySelector('button[type="submit"]');
    var meta = document.getElementById('chat-meta');
    chatForm.addEventListener('submit', function (evt) {
      evt.preventDefault();
      var text = input.value.trim();
      if (!text) return;
      var userRow = document.createElement('div');
      userRow.className = 'msg is-user';
      userRow.innerHTML = '<span class="msg-avatar">我</span><div class="msg-bubble"></div>';
      userRow.querySelector('.msg-bubble').textContent = text;
      body.appendChild(userRow);
      input.value = '';
      body.scrollTop = body.scrollHeight;
      window.setTimeout(function () {
        var botRow = document.createElement('div');
        botRow.className = 'msg';
        botRow.innerHTML = '<span class="msg-avatar">辰</span><div class="msg-bubble"><p>已收到你的问题。原型演示中，我基于知识库「产品帮助中心」给出模拟回答：可在 Agent 配置中调整模型、知识库与工具，然后发布新版本进行验证。</p><div class="msg-meta"><span>模拟响应</span><span>约 1.2 s</span></div></div>';
        body.appendChild(botRow);
        body.scrollTop = body.scrollHeight;
        if (meta) meta.textContent = '已发送 ' + (Number((meta.dataset.count || '1')) + 1) + ' 轮测试';
      }, 520);
    });
    if (input) {
      input.addEventListener('keydown', function (evt) {
        if (evt.key === 'Enter' && !evt.shiftKey) {
          evt.preventDefault();
          if (sendBtn) sendBtn.click();
        }
      });
    }
  }

  function init() {
    document.querySelectorAll('.nav-link.active, .nav-sub-link.active').forEach(function () { /* 保留服务端标记 */ });
    initNavigation();
    initGlobalActions();
    initTabs();
    initForms();
    initChat();

    var adminStrip = document.querySelector('[data-profile="perm-strip"]');
    if (adminStrip && !adminStrip.getAttribute('data-admin-html')) {
      adminStrip.setAttribute('data-admin-html', adminStrip.innerHTML);
    }

    var initialRole = document.body.getAttribute('data-initial-role') || getStoredRole();
    applyRole(initialRole, true);

    var dateEls = document.querySelectorAll('[data-today]');
    if (dateEls.length) {
      var now = new Date();
      var text = now.getFullYear() + ' 年 ' + (now.getMonth() + 1) + ' 月 ' + now.getDate() + ' 日';
      dateEls.forEach(function (el) { el.textContent = text; });
    }
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
