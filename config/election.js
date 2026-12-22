// Publication of Electoral Opinion Polls Act (Cap. 7B), s.7: no poll results on
// election day or in the five days before it. Times are East Africa Time.
const BLACKOUT_START = new Date('2027-08-05T00:00:00+03:00');
const BLACKOUT_END = new Date('2027-08-11T00:00:00+03:00');

function inBlackout(now = new Date()) {
  return now >= BLACKOUT_START && now < BLACKOUT_END;
}

module.exports = { inBlackout };
