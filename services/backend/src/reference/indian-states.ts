/**
 * Indian States and Union Territories (codes as used in vehicle registration / ISO 3166-2:IN where common).
 * `lgdCode` is the state code in the Local Government Directory (lgdirectory.gov.in), which links
 * each state to its districts and sub-districts (mandals / taluks / tehsils).
 */
export const INDIAN_STATES: ReadonlyArray<{ code: string; name: string; type: 'STATE' | 'UT'; lgdCode: number }> = [
  { code: 'AP', name: 'Andhra Pradesh', type: 'STATE', lgdCode: 28 },
  { code: 'AR', name: 'Arunachal Pradesh', type: 'STATE', lgdCode: 12 },
  { code: 'AS', name: 'Assam', type: 'STATE', lgdCode: 18 },
  { code: 'BR', name: 'Bihar', type: 'STATE', lgdCode: 10 },
  { code: 'CG', name: 'Chhattisgarh', type: 'STATE', lgdCode: 22 },
  { code: 'GA', name: 'Goa', type: 'STATE', lgdCode: 30 },
  { code: 'GJ', name: 'Gujarat', type: 'STATE', lgdCode: 24 },
  { code: 'HR', name: 'Haryana', type: 'STATE', lgdCode: 6 },
  { code: 'HP', name: 'Himachal Pradesh', type: 'STATE', lgdCode: 2 },
  { code: 'JH', name: 'Jharkhand', type: 'STATE', lgdCode: 20 },
  { code: 'KA', name: 'Karnataka', type: 'STATE', lgdCode: 29 },
  { code: 'KL', name: 'Kerala', type: 'STATE', lgdCode: 32 },
  { code: 'MP', name: 'Madhya Pradesh', type: 'STATE', lgdCode: 23 },
  { code: 'MH', name: 'Maharashtra', type: 'STATE', lgdCode: 27 },
  { code: 'MN', name: 'Manipur', type: 'STATE', lgdCode: 14 },
  { code: 'ML', name: 'Meghalaya', type: 'STATE', lgdCode: 17 },
  { code: 'MZ', name: 'Mizoram', type: 'STATE', lgdCode: 15 },
  { code: 'NL', name: 'Nagaland', type: 'STATE', lgdCode: 13 },
  { code: 'OD', name: 'Odisha', type: 'STATE', lgdCode: 21 },
  { code: 'PB', name: 'Punjab', type: 'STATE', lgdCode: 3 },
  { code: 'RJ', name: 'Rajasthan', type: 'STATE', lgdCode: 8 },
  { code: 'SK', name: 'Sikkim', type: 'STATE', lgdCode: 11 },
  { code: 'TN', name: 'Tamil Nadu', type: 'STATE', lgdCode: 33 },
  { code: 'TG', name: 'Telangana', type: 'STATE', lgdCode: 36 },
  { code: 'TR', name: 'Tripura', type: 'STATE', lgdCode: 16 },
  { code: 'UP', name: 'Uttar Pradesh', type: 'STATE', lgdCode: 9 },
  { code: 'UK', name: 'Uttarakhand', type: 'STATE', lgdCode: 5 },
  { code: 'WB', name: 'West Bengal', type: 'STATE', lgdCode: 19 },
  { code: 'AN', name: 'Andaman and Nicobar Islands', type: 'UT', lgdCode: 35 },
  { code: 'CH', name: 'Chandigarh', type: 'UT', lgdCode: 4 },
  { code: 'DH', name: 'Dadra and Nagar Haveli and Daman and Diu', type: 'UT', lgdCode: 38 },
  { code: 'DL', name: 'Delhi', type: 'UT', lgdCode: 7 },
  { code: 'JK', name: 'Jammu and Kashmir', type: 'UT', lgdCode: 1 },
  { code: 'LA', name: 'Ladakh', type: 'UT', lgdCode: 37 },
  { code: 'LD', name: 'Lakshadweep', type: 'UT', lgdCode: 31 },
  { code: 'PY', name: 'Puducherry', type: 'UT', lgdCode: 34 },
];

export const STATE_CODES = INDIAN_STATES.map((s) => s.code);
export const stateName = (code: string) => INDIAN_STATES.find((s) => s.code === code)?.name ?? code;
