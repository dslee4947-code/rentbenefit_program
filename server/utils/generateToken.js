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
    expiresIn: '30d', // 30일간 유효
  });
};

export default generateToken;
