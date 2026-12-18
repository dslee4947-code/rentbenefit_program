import jwt from 'jsonwebtoken';
import User from '../models/User.js';
import { getJwtSecret } from '../utils/jwtSecret.js';

// 요청 헤더의 JWT를 검증하고 req.user에 실제 DB 유저를 주입한다.
// (클라이언트가 보내는 role 값을 그대로 신뢰하지 않기 위함)
export const protect = async (req, res, next) => {
  let token;

  const authHeader = req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    token = authHeader.split(' ')[1];
  }

  if (!token) {
    return res.status(401).json({ message: '인증 토큰이 필요합니다. 로그인 후 다시 시도해주세요.' });
  }

  try {
    const secret = getJwtSecret();
    const decoded = jwt.verify(token, secret);

    const user = await User.findById(decoded.id).select('-password');
    if (!user) {
      return res.status(401).json({ message: '유효하지 않은 계정입니다.' });
    }
    // 정지·거절된 계정은 이미 로그인해 둔 컴퓨터에서도 바로 막는다.
    // (예전에는 로그인할 때만 확인해서, 정지해도 토큰이 끝나는 30일까지 쓸 수 있었다. 2026-12-18)
    if (user.status && user.status !== 'ACTIVE') {
      return res.status(401).json({ message: '사용이 정지된 계정입니다. 관리자에게 문의해 주세요.' });
    }

    req.user = user;
    next();
  } catch (error) {
    return res.status(401).json({ message: '인증 토큰이 유효하지 않습니다.' });
  }
};
