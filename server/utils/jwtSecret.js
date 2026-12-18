/**
 * 로그인 토큰(JWT)을 서명·검사하는 비밀키.
 *
 * 예전에는 JWT_SECRET이 없으면 코드에 적힌 기본값을 썼다. 그 값은 코드를 본 사람이면
 * 누구나 알 수 있어, 설정이 빠진 서버에서는 로그인을 흉내 낼 수 있었다.
 * 이제 기본값 없이, 설정이 없으면 로그인과 인증을 모두 거절한다. (2026-12-18)
 */
export const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET이 서버에 설정되지 않았습니다.');
  return secret;
};
