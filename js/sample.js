/*! CodeSpare · 内置示例数据（仅用于演示，无副作用） */
(function (root) {
  'use strict';

  var before = [
    '// 用户服务：根据 ID 获取用户资料',
    'async function getUserProfile(userId) {',
    '  if (!userId) {',
    '    throw new Error("userId is required");',
    '  }',
    '',
    '  const user = await db.users.findOne({ id: userId });',
    '  if (!user) {',
    '    return null;',
    '  }',
    '',
    '  const avatar = user.avatar || "/images/default.png";',
    '  const name = user.nickname || user.username;',
    '',
    '  return {',
    '    id: user.id,',
    '    name: name,',
    '    avatar: avatar,',
    '    joinedAt: user.created_at,',
    '  };',
    '}'
  ].join('\n');

  var after = [
    '// 用户服务：根据 ID 获取用户资料（带缓存）',
    'const CACHE_TTL = 5 * 60 * 1000;',
    '',
    'async function getUserProfile(userId, options = {}) {',
    '  if (!userId) {',
    '    throw new TypeError("userId is required");',
    '  }',
    '',
    '  const cacheKey = `user:${userId}`;',
    '  const cached = cache.get(cacheKey);',
    '  if (cached && !options.force) {',
    '    return cached;',
    '  }',
    '',
    '  const user = await db.users.findOne({ id: userId });',
    '  if (!user) {',
    '    return null;',
    '  }',
    '',
    '  const profile = {',
    '    id: user.id,',
    '    name: user.nickname || user.username,',
    '    avatar: user.avatar || "/images/default.png",',
    '    joinedAt: user.created_at,',
    '    isVerified: Boolean(user.email_verified_at),',
    '  };',
    '',
    '  cache.set(cacheKey, profile, CACHE_TTL);',
    '  return profile;',
    '}'
  ].join('\n');

  root.CodeSpareSample = {
    a: before,
    b: after,
    nameA: 'user-service.before.js',
    nameB: 'user-service.after.js'
  };
})(typeof self !== 'undefined' ? self : this);
