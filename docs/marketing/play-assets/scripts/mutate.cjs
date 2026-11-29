// Adds packing, expenses and round-trip flights to the demo Paris trip (demo data only).
module.exports = function mutate(trips) {
  const STAMP = '2026-01-01T00:00:00.000Z';
  const addDays = (d, n) => { const t = new Date(d + 'T00:00:00Z'); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10); };
  return trips.map((trip) => {
    if (trip.id !== 'demo-paris') return trip;
    const s = trip.startDate, e = trip.endDate;
    const flights = [
      { from: '인천 (ICN)', to: '파리 (CDG)', depDate: s, depTime: '00:35', arrDate: s, arrTime: '07:05' },
      { from: '파리 (CDG)', to: '인천 (ICN)', depDate: e, depTime: '19:30', arrDate: addDays(e, 1), arrTime: '14:50' },
    ];
    const places = [...trip.places];
    const schedule = [...trip.schedule];
    flights.forEach((f, i) => {
      const id = `${trip.id}-f${i + 1}`;
      places.push({ id, name: `✈ ${f.from} → ${f.to}`, city: f.to, category: '기타', stayMinutes: 60, priority: 1, hoursVerified: true, note: `항공편 - · 출발 ${f.depDate} ${f.depTime} · 도착 ${f.arrDate} ${f.arrTime}`, providerId: `flight:-:${f.depDate}:${f.depTime}`, source: 'manual', updatedAt: STAMP });
      const items = f.arrDate === f.depDate ? [[f.depDate, f.depTime, f.arrTime]] : [[f.depDate, f.depTime, '23:59'], [f.arrDate, '00:00', f.arrTime]];
      items.filter(([d]) => d >= s && d <= e).forEach(([date, start, end], j) => schedule.push({ id: `${id}-${j + 1}`, placeId: id, date, start, end, fixed: true, travelMinutes: 0, travelSource: 'estimated', timeSource: 'user', updatedAt: STAMP }));
    });
    const ex = (i, title, amount, currency, category, date, time, payer) => ({ id: `${trip.id}-e${i}`, title, amount, currency, category, date, time, payer: payer || '나', split: [], createdAt: STAMP, updatedAt: STAMP });
    return {
      ...trip,
      places,
      schedule,
      budget: 6_000_000,
      expenseRates: { EUR: 1500 },
      expenses: [
        ex(1, '항공권 3명', 2_940_000, 'KRW', '여행 준비', addDays(s, -40)),
        ex(2, '마레 지구 숙소 3박', 960_000, 'KRW', '숙박', addDays(s, -30), undefined, '지우'),
        ex(3, '뮤지엄 패스', 186, 'EUR', '관광', addDays(s, -5), undefined, '민서'),
        ex(4, '공항 RER', 42, 'EUR', '교통', s, '17:30'),
        ex(5, '크루아상·커피', 27, 'EUR', '카페·간식', addDays(s, 1), '08:40', '지우'),
      ],
      packing: [
        ['여권', true], ['충전기·보조배터리', true], ['유럽 여행자 보험', true], ['eSIM', true], ['접이식 우산', false], ['편한 운동화', false], ['상비약', false],
      ].map(([text, done], i) => ({ id: `${trip.id}-k${i + 1}`, text, done })),
    };
  });
};
