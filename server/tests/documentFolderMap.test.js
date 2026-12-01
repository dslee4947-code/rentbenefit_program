import test from 'node:test';
import assert from 'node:assert/strict';
import {
  mergeSettings, buildFolderMap, contractPartyRoot, contractNoOfFolder, partyKeyOf, newPartyFolderName, dayLabelOf
} from '../utils/documentPath.js';

const settingsWith = (map) => ({ ...mergeSettings(null), folderMap: buildFolderMap(map) });

const MAP = {
  parties: [
    { name: '신흥정보통신㈜', folder: '장기렌트/25일 신흥정보통신(주)' },
    { name: '렌트베네핏', folder: '단기렌트/렌트베네핏 차량' }
  ],
  contracts: [
    { contractNo: '22020006', folder: '장기렌트/5일_신흥정보통신(주) 계약서' },
    { contractNo: '21110022_1', folder: '장기렌트/15일_(주)동천에스씨' }
  ]
};

test('연결표에 없는 회사는 예전처럼 장기렌트/회사명', () => {
  assert.deepEqual(contractPartyRoot(settingsWith(null), '㈜동춘푸드'), ['RENT', '장기렌트', '㈜동춘푸드']);
});

test('(주)·㈜·주식회사·띄어쓰기가 달라도 같은 회사 폴더로 간다', () => {
  const s = settingsWith(MAP);
  assert.equal(partyKeyOf('신흥정보통신(주)'), partyKeyOf('신흥정보통신㈜'));
  assert.deepEqual(contractPartyRoot(s, '신흥정보통신 (주)'), ['RENT', '장기렌트', '25일 신흥정보통신(주)']);
  assert.deepEqual(contractPartyRoot(s, '렌트베네핏'), ['RENT', '단기렌트', '렌트베네핏 차량']);
});

test('출금일이 다른 계약은 계약번호로 따로 연결한 폴더를 쓴다', () => {
  const s = settingsWith(MAP);
  assert.equal(contractNoOfFolder(s, '22020006_Ray Van_8대'), '22020006');
  assert.deepEqual(contractPartyRoot(s, '신흥정보통신㈜', '22020006'), ['RENT', '장기렌트', '5일_신흥정보통신(주) 계약서']);
  assert.deepEqual(contractPartyRoot(s, '신흥정보통신㈜', '23070004'), ['RENT', '장기렌트', '25일 신흥정보통신(주)']);
});

test('밑줄이 든 계약번호도 계약 폴더 이름에서 찾는다', () => {
  const s = settingsWith(MAP);
  assert.equal(contractNoOfFolder(s, '21110022_1_Ray Van_1대'), '21110022_1');
  assert.equal(contractNoOfFolder(s, '21110022_Ray_1대'), '');
});

test('새 폴더 이름은 출금일_회사명_담당자', () => {
  assert.equal(dayLabelOf(25), '25일');
  assert.equal(dayLabelOf(31), '말일');
  assert.equal(dayLabelOf(null), '00.결제일');
  assert.equal(newPartyFolderName({ billingDay: 15, partyName: '(주)다인누리', manager: '구정훈 대표님' }), '15일_(주)다인누리_구정훈 대표님');
  assert.equal(newPartyFolderName({ billingDay: 10, partyName: '나은약국', manager: '' }), '10일_나은약국');
});
