// Common UK models for each make, offered as suggestions in the Model box on Add vehicle.
// Our own list, not a DVLA or industry data feed: it covers the main van, truck and car makes and is not complete.
// The Model box always accepts anything typed, so a missing model never blocks adding a vehicle.
const MODELS: Record<string, string[]> = {
  ford: ['Transit', 'Transit Custom', 'Transit Connect', 'Transit Courier', 'E-Transit', 'E-Transit Custom', 'Ranger', 'Fiesta', 'Focus', 'Puma', 'Kuga', 'Mondeo', 'Galaxy', 'S-Max', 'Tourneo Custom', 'Tourneo Connect', 'Mustang Mach-E', 'Explorer'],
  volkswagen: ['Transporter', 'Crafter', 'Caddy', 'Amarok', 'ID. Buzz', 'ID. Buzz Cargo', 'Caravelle', 'Multivan', 'California', 'Polo', 'Golf', 'Passat', 'Tiguan', 'T-Roc', 'T-Cross', 'Touran', 'Touareg', 'ID.3', 'ID.4', 'ID.5', 'ID.7', 'Up'],
  'mercedes-benz': ['Sprinter', 'eSprinter', 'Vito', 'eVito', 'Citan', 'eCitan', 'V-Class', 'Actros', 'Arocs', 'Atego', 'Antos', 'Econic', 'A-Class', 'B-Class', 'C-Class', 'E-Class', 'S-Class', 'CLA', 'GLA', 'GLB', 'GLC', 'GLE', 'EQA', 'EQB', 'EQC', 'EQE', 'EQS'],
  vauxhall: ['Vivaro', 'Vivaro Electric', 'Movano', 'Movano Electric', 'Combo', 'Combo Electric', 'Corsa', 'Astra', 'Mokka', 'Frontera', 'Grandland', 'Insignia', 'Zafira'],
  peugeot: ['Partner', 'E-Partner', 'Expert', 'E-Expert', 'Boxer', 'E-Boxer', 'Rifter', 'Traveller', '208', 'E-208', '308', '408', '508', '2008', 'E-2008', '3008', '5008'],
  citroen: ['Berlingo', 'E-Berlingo', 'Dispatch', 'E-Dispatch', 'Relay', 'E-Relay', 'SpaceTourer', 'C3', 'C3 Aircross', 'C4', 'C5 Aircross', 'C5 X', 'Ami'],
  renault: ['Trafic', 'Trafic E-Tech', 'Master', 'Master E-Tech', 'Kangoo', 'Kangoo E-Tech', 'Clio', 'Captur', 'Megane', 'Austral', 'Arkana', 'Scenic', 'Zoe'],
  nissan: ['Primastar', 'Interstar', 'Townstar', 'NV200', 'NV250', 'NV300', 'NV400', 'e-NV200', 'Navara', 'Micra', 'Juke', 'Qashqai', 'X-Trail', 'Leaf', 'Ariya'],
  toyota: ['Proace', 'Proace City', 'Proace Max', 'Hilux', 'Land Cruiser', 'Aygo X', 'Yaris', 'Yaris Cross', 'Corolla', 'C-HR', 'RAV4', 'Prius', 'bZ4X'],
  fiat: ['Ducato', 'E-Ducato', 'Doblo', 'E-Doblo', 'Scudo', 'E-Scudo', 'Fiorino', 'Talento', '500', '500e', 'Panda', 'Tipo', '600'],
  iveco: ['Daily', 'eDaily', 'Eurocargo', 'S-Way', 'X-Way', 'Stralis'],
  man: ['TGE', 'TGL', 'TGM', 'TGS', 'TGX'],
  daf: ['LF', 'CF', 'XF', 'XG', 'XG+', 'XB', 'XD'],
  scania: ['P-series', 'G-series', 'R-series', 'S-series', 'L-series'],
  volvo: ['FL', 'FE', 'FM', 'FMX', 'FH', 'FH16', 'XC40', 'EX30', 'EX40', 'XC60', 'XC90', 'EX90', 'V60', 'V90', 'S60', 'S90'],
  isuzu: ['D-Max', 'N-Series', 'Forward', 'Grafter'],
  ldv: ['Deliver 9', 'eDeliver 3', 'eDeliver 7', 'eDeliver 9', 'V80', 'T60', 'Mifa 9'],
  maxus: ['Deliver 9', 'eDeliver 3', 'eDeliver 7', 'eDeliver 9', 'T60', 'T90 EV', 'Mifa 9'],
  mitsubishi: ['L200', 'Outlander', 'Eclipse Cross', 'ASX'],
  tesla: ['Model 3', 'Model Y', 'Model S', 'Model X'],
  bmw: ['1 Series', '2 Series', '3 Series', '4 Series', '5 Series', '7 Series', 'X1', 'X2', 'X3', 'X4', 'X5', 'X6', 'X7', 'i4', 'i5', 'i7', 'iX', 'iX1', 'iX3'],
  audi: ['A1', 'A3', 'A4', 'A5', 'A6', 'A8', 'Q2', 'Q3', 'Q4 e-tron', 'Q5', 'Q6 e-tron', 'Q7', 'Q8', 'e-tron GT'],
  skoda: ['Fabia', 'Scala', 'Octavia', 'Superb', 'Kamiq', 'Karoq', 'Kodiaq', 'Enyaq', 'Elroq'],
  seat: ['Ibiza', 'Leon', 'Arona', 'Ateca', 'Tarraco'],
  cupra: ['Born', 'Formentor', 'Leon', 'Ateca', 'Tavascan', 'Terramar'],
  kia: ['Picanto', 'Rio', 'Ceed', 'XCeed', 'Stonic', 'Niro', 'Sportage', 'Sorento', 'EV3', 'EV6', 'EV9', 'PV5'],
  hyundai: ['i10', 'i20', 'i30', 'Bayon', 'Kona', 'Tucson', 'Santa Fe', 'Ioniq 5', 'Ioniq 6', 'Inster'],
  dacia: ['Sandero', 'Sandero Stepway', 'Jogger', 'Duster', 'Bigster', 'Spring'],
  mg: ['MG3', 'MG4', 'MG5', 'MGS5', 'ZS', 'HS', 'Cyberster'],
  honda: ['Jazz', 'Civic', 'HR-V', 'ZR-V', 'CR-V', 'e:Ny1'],
  mazda: ['Mazda2', 'Mazda3', 'CX-30', 'CX-5', 'CX-60', 'CX-80', 'MX-5', 'MX-30'],
  'land rover': ['Defender', 'Discovery', 'Discovery Sport', 'Range Rover', 'Range Rover Sport', 'Range Rover Velar', 'Range Rover Evoque'],
  jaguar: ['E-Pace', 'F-Pace', 'I-Pace', 'XE', 'XF'],
  mini: ['Cooper', 'Countryman', 'Clubman', 'Aceman'],
  suzuki: ['Swift', 'Ignis', 'Vitara', 'S-Cross', 'Jimny'],
  polestar: ['Polestar 2', 'Polestar 3', 'Polestar 4'],
  byd: ['Dolphin', 'Atto 3', 'Seal', 'Seal U', 'Sealion 7'],
  lexus: ['UX', 'NX', 'RX', 'LBX', 'ES', 'RZ'],
  porsche: ['911', 'Taycan', 'Macan', 'Cayenne', 'Panamera']
};

const key = (make: string) => make.trim().toLowerCase().replace(/\s+/g, ' ');

// The models we know for a make, or an empty list. Matches however the make is written ("FORD", "Ford ", "ford").
export function modelsForMake(make: string | null | undefined): string[] {
  return MODELS[key(make ?? '')] ?? [];
}
