import jwt from 'jsonwebtoken';
import { getJwtSecret } from './jwtSecret.js';

/**
 * JWT 토큰을 생성하는 함수
 * @param {string} id - 유저 DB ID
 * @returns {string} JWT 토큰
 */
const generateToken = (id) => {
  const secret = getJwtSecret();
  
  return jwt.sign({ id }, secret, {
    expiresIn: '7d', // 7일간 유효 (대표님 2026-12-18, 예전 30일)
  });
};

export default generateToken;
