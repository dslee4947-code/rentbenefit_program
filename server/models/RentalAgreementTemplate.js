import mongoose from 'mongoose';
const { Schema } = mongoose;

/**
 * 청구서 뒤에 붙이는 단기 차량 임대 계약서 양식(PDF).
 *
 * 에이치와이파트너즈처럼 장기 계약 하나를 해마다 다른 차로 11개월씩 쓰는 고객은 청구서마다 그달의 단기 계약서를 함께 보낸다
 * (대표님 2026-12-23). 엑셀이 만들던 계약서 쪽(계약서 + 자동차대여표준약관)을 그대로 양식으로 두고,
 * 차종·차량번호·대여기간·금액만 바꿔 찍는다(utils/rentalAgreement.js).
 * 고객 이름·연락처·배차장소가 양식에 들어 있어 저장소가 아니라 DB에 둔다.
 */
const RentalAgreementTemplateSchema = new Schema({
  name: { type: String, required: true },
  data: { type: Buffer, required: true }, // 계약서 쪽만 남긴 PDF
  source: { type: String, default: '' } // 어느 파일에서 떼어 왔는지
}, { timestamps: true });

export default mongoose.model('RentalAgreementTemplate', RentalAgreementTemplateSchema);
