import VehicleLedger from '../models/VehicleLedger.js';

/**
 * 갑지(차량 원장)에 적힌 이 계약의 렌트료 입금을 회차별로 모은다.
 *
 * 갑지는 엑셀에서 10분마다 들어오지만, 청구 회차표의 '입금완료'는 자금팀이 따로 찍는다.
 * 그래서 돈은 들어왔는데 회차표가 아직 '청구됨'인 회차가 생긴다(대아하이테크 59회차, 2026-12-03).
 * 만기 비교표·인수 안내는 이 값으로 입금 여부를 함께 본다.
 *
 * 연장한 차는 원장 하나에 구간(periodSeq)이 여럿이라, 이 계약 구간의 줄만 센다.
 * 한 계약에 차가 여러 대면 원장마다 차 몫으로 나뉘어 적혀 있으므로 더한다.
 * @returns {Promise<{no: number, amount: number, date: Date|null}[]>}
 */
export const ledgerRentPaymentsOf = async (contractId) => {
  const id = String(contractId || '');
  if (!id) return [];
  const ledgers = await VehicleLedger.find({ $or: [{ contract: id }, { 'contractPeriods.contract': id }] })
    .select('contract contractPeriods entries.side entries.category entries.round entries.amount entries.date entries.periodSeq')
    .lean();
  const byNo = new Map();
  for (const l of ledgers) {
    const periods = l.contractPeriods || [];
    const seqs = new Set(periods.filter((p) => String(p.contract || '') === id).map((p) => p.seq || 1));
    if (!periods.length && String(l.contract || '') === id) seqs.add(1);
    for (const e of l.entries || []) {
      if (e.side !== '입금' || e.category !== '렌트료' || !(e.round > 0) || !seqs.has(e.periodSeq || 1)) continue;
      const row = byNo.get(e.round) || { no: e.round, amount: 0, date: null };
      row.amount += Number(e.amount) || 0;
      if (e.date && (!row.date || new Date(e.date) > row.date)) row.date = new Date(e.date);
      byNo.set(e.round, row);
    }
  }
  return [...byNo.values()].sort((a, b) => a.no - b.no);
};

/**
 * 여러 계약을 한 번에: 갑지에 렌트료 입금이 적힌 회차 열쇠('계약id|회차') 모음.
 *
 * 대시보드 "입금 기록이 끊긴 계약"은 회차표의 '입금완료'만 보고 고른다. 자금팀이 회차표를 늦게 찍으면
 * 돈이 들어온 계약까지 끊긴 계약으로 뜬다(2026-12-09: 카멜 11/30 입금을 찍자 11/25 출금분 10건이 한꺼번에 뜸).
 * 갑지에 그 회차 입금이 있으면 끊긴 것으로 보지 않는다.
 * @param {Array<string>} contractIds
 * @returns {Promise<Set<string>>}
 */
export const ledgerPaidRoundKeys = async (contractIds) => {
  const ids = [...new Set((contractIds || []).map(String))];
  const keys = new Set();
  if (!ids.length) return keys;
  const ledgers = await VehicleLedger.find({ $or: [{ contract: { $in: ids } }, { 'contractPeriods.contract': { $in: ids } }] })
    .select('contract contractPeriods entries.side entries.category entries.round entries.amount entries.periodSeq')
    .lean();
  for (const l of ledgers) {
    const periods = l.contractPeriods || [];
    // 구간 번호 → 그 구간의 계약
    const seqToContract = new Map(periods.filter((p) => p.contract).map((p) => [p.seq || 1, String(p.contract)]));
    if (!periods.length && l.contract) seqToContract.set(1, String(l.contract));
    for (const e of l.entries || []) {
      if (e.side !== '입금' || e.category !== '렌트료' || !(e.round > 0) || !(Number(e.amount) > 0)) continue;
      const contract = seqToContract.get(e.periodSeq || 1);
      if (contract && ids.includes(contract)) keys.add(`${contract}|${e.round}`);
    }
  }
  return keys;
};
