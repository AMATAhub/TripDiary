/**
 * 항공권 캡처 → 글자 인식(OCR) 결과에서 편명·공항·날짜·현지 시각을 찾아요 (AC-FLTOCR).
 * 시험 글자 두 개(KO_APP·EN_TABLE)는 시험용 예약 화면을 실제로 판독(tesseract eng, psm 4)한 결과 그대로예요. 편명·시각은 시험용 값이에요.
 */
import { describe, expect, it } from 'vitest';
import { airportLabel, parseTicketText } from '@/domain/ticketParse';

const KO_APP = `Oil 2F 2 Al
Cfo ABC123 - A491 1%
7s ® - 7C2157
PUS                                      TAG
24          =z
2026.12.14(&) 21:05                               2026.12.15(2}) 00:50
QE H.7C2158
TAG                            PUS
2g                      -        FA
2026.12.18(3) 01:45                        2026.12.18(3) 07:00
Z ZHZH KRW 412,300`;

const EN_TABLE = `Itinerary / e-Ticket Receipt
Booking reference: QX7P2L Passenger: KIM/MINSU MR
Flight           From                   To             Departure       Arrival
KE       Seoul Incheon        Tokyo Narita          14DEC         14DEC
703       (ICN)                  (NRT)                 09:10           11:30
KE        Tokyo Narita          Seoul Incheon        18DEC          18DEC
704       (NRT)                 (ICN)                  12:55           15:35`;

const NEAR = { near: '2026-12-14' };

describe('parseTicketText — 실제 판독 글자', () => {
  it('AC-FLTOCR-01 한국어 예약 화면: 왕복 두 편을 출발 순서로 (부산→보홀은 자정 넘어 다음 날 도착)', () => {
    const result = parseTicketText(KO_APP, NEAR);
    expect(result.tooMany).toBe(false);
    expect(result.legs).toEqual([
      { number: '7C2157', from: 'PUS', to: 'TAG', depDate: '2026-12-14', depTime: '21:05', arrDate: '2026-12-15', arrTime: '00:50' },
      { number: '7C2158', from: 'TAG', to: 'PUS', depDate: '2026-12-18', depTime: '01:45', arrDate: '2026-12-18', arrTime: '07:00' },
    ]);
  });

  it('영문 일정표: 두 줄로 꺾인 편명(KE / 703)·괄호 공항 코드·14DEC 날짜', () => {
    const expected = [
      { number: 'KE703', from: 'ICN', to: 'NRT', depDate: '2026-12-14', depTime: '09:10', arrDate: '2026-12-14', arrTime: '11:30' },
      { number: 'KE704', from: 'NRT', to: 'ICN', depDate: '2026-12-18', depTime: '12:55', arrDate: '2026-12-18', arrTime: '15:35' },
    ];
    expect(parseTicketText(EN_TABLE, NEAR).legs).toEqual(expected);
    // 브라우저 판독은 줄 사이에 빈 줄을 넣기도 해요 ("KE … 18DEC" ↵ ↵ "704 …")
    expect(parseTicketText(EN_TABLE.replace(/\n/g, '\n\n'), NEAR).legs).toEqual(expected);
  });
});

describe('parseTicketText — 여러 표기', () => {
  it('한국어 날짜(12월 14일)·오전/오후 시각, 연도 없으면 여행 날짜에 가까운 해로', () => {
    const text = `가는 편 LJ 201\n인천 ICN 12월 14일 오후 7:20\n도쿄 NRT 12월 14일 오후 9:45`;
    expect(parseTicketText(text, { near: '2026-12-10' }).legs).toEqual([{ number: 'LJ201', from: 'ICN', to: 'NRT', depDate: '2026-12-14', depTime: '19:20', arrDate: '2026-12-14', arrTime: '21:45' }]);
    // 1월 여행을 12월에 보면 다음 해예요
    const january = `OZ 102 ICN 1월 3일 08:00 NRT 1월 3일 10:20`;
    expect(parseTicketText(january, { near: '2027-01-02' }).legs[0]).toMatchObject({ depDate: '2027-01-03' });
  });

  it('영문 날짜(Dec 14, 2026 · 14 Dec)·AM/PM·+1 표시', () => {
    const text = `Flight 5J 189 Manila (MNL) - Seoul (ICN)\nDepart Dec 14, 2026 11:55 PM   Arrive 05:10 AM +1`;
    expect(parseTicketText(text, NEAR).legs).toEqual([{ number: '5J189', from: 'MNL', to: 'ICN', depDate: '2026-12-14', depTime: '23:55', arrDate: '2026-12-15', arrTime: '05:10' }]);
    const short = `TW 281 14 Dec 08:30 ICN -> 11:40 CEB`;
    expect(parseTicketText(short, NEAR).legs[0]).toMatchObject({ number: 'TW281', depDate: '2026-12-14', depTime: '08:30', arrTime: '11:40', from: 'ICN', to: 'CEB' });
  });

  it('같은 편명이 머리와 본문에 두 번 나오면 한 편으로 합쳐요', () => {
    const text = `7C2157 예약 확정\n7C2157\nPUS 2026.12.14 21:05\nTAG 2026.12.15 00:50`;
    expect(parseTicketText(text, NEAR).legs).toHaveLength(1);
    expect(parseTicketText(text, NEAR).legs[0]).toMatchObject({ number: '7C2157', depTime: '21:05', arrTime: '00:50', arrDate: '2026-12-15' });
  });
});

describe('parseTicketText — 못 읽은 것·틀린 것', () => {
  it('AC-FLTOCR-03 일부만: 공항·시각을 못 읽은 칸은 빈 값이에요', () => {
    expect(parseTicketText(`7C2157\n2026.12.14 21:05`, NEAR).legs).toEqual([{ number: '7C2157', from: '', to: '', depDate: '2026-12-14', depTime: '21:05', arrDate: '', arrTime: '' }]);
  });

  it('AC-FLTOCR-04 편명이 없으면 아무것도 채우지 않아요', () => {
    expect(parseTicketText('예약 상세\n총 결제금액 KRW 412,300', NEAR)).toEqual({ legs: [], tooMany: false });
    expect(parseTicketText('', NEAR)).toEqual({ legs: [], tooMany: false });
  });

  it('AC-FLTOCR-07 공항이 아닌 세 글자(KRW·ADT·DEC·KIM 등)·예약번호·금액은 편명이나 공항으로 보지 않아요', () => {
    const text = `Booking ABC123 ADT KIM/MINSU\nKE 703 ICN 14DEC 09:10 NRT 11:30\nFare KRW 412,300 TAX USD 12`;
    expect(parseTicketText(text, NEAR).legs).toEqual([{ number: 'KE703', from: 'ICN', to: 'NRT', depDate: '2026-12-14', depTime: '09:10', arrDate: '2026-12-14', arrTime: '11:30' }]);
    // 날짜의 12.14는 시각이 아니에요
    expect(parseTicketText(`7C2157 2026.12.14`, NEAR).legs[0]).toMatchObject({ depTime: '', arrTime: '' });
  });

  it('AC-FLTOCR-08 편이 3개 이상이면(경유) 채우지 않아요', () => {
    const text = `KE 621 ICN 09:00 MNL 12:00\nPR 2775 MNL 15:00 TAG 16:30\nPR 2776 TAG 17:30 MNL 18:45`;
    expect(parseTicketText(text, NEAR)).toEqual({ legs: [], tooMany: true });
  });
});

describe('airportLabel', () => {
  it('아는 공항은 "도시 (코드)", 모르는 공항은 코드만', () => {
    expect(airportLabel('TAG')).toBe('보홀 (TAG)');
    expect(airportLabel('PUS')).toBe('부산 (PUS)');
    expect(airportLabel('XYZ')).toBe('XYZ');
    expect(airportLabel('')).toBe('');
  });
});
