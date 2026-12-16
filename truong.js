/* Bảng cấu hình trường theo loại hình.
   Thêm loại hình mới hoặc ô riêng: chỉ sửa file này.
   Khóa dữ liệu (key) bằng tiếng Anh để sau này đưa thẳng vào dự án thật. */

const UNITS = ['/món', '/tô', '/dĩa', '/ly', '/chai', '/kg', '/phần', '/người', '/người lớn', '/trẻ em',
  '/vé', '/vé kết hợp', '/giờ', '/lượt', '/lần', '/ngày', '/đêm', '/phòng', '/bộ', '/xe'];

/* form: full = đầy đủ; compact = rút gọn (không có giới thiệu, giá, đơn giá, ảnh quán, tiện ích) */
const CATEGORIES = [
  { key: 'eat', name: 'Ăn', form: 'full', unit: '/món' },
  { key: 'drink', name: 'Uống', form: 'full', unit: '/ly' },
  { key: 'drinking', name: 'Làm tí Huda', form: 'full', unit: '/món' },
  { key: 'sightseeing', name: 'Tham quan', form: 'full', unit: '/người lớn', hide: ['social'], priceItemsTitle: 'Giá vé' },
  { key: 'fun', name: 'Vui chơi', form: 'full', unit: '/giờ' },
  { key: 'service', name: 'Dịch vụ', form: 'full', unit: '/lần' },
  { key: 'shopping', name: 'Mua sắm', form: 'full', unit: '/kg', priceItemsTitle: 'Mặt hàng tiêu biểu' },
  { key: 'stay', name: 'Lưu trú', form: 'full', unit: '/đêm', priceItemsTitle: 'Giá phòng' },
  { key: 'rental', name: 'Thuê xe', form: 'full', unit: '/ngày', priceItemsTitle: 'Giá thuê theo loại xe' },
  { key: 'grocery', name: 'Tạp hóa', form: 'compact', icon: '🛒' },
  { key: 'pharmacy', name: 'Hiệu thuốc', form: 'compact', icon: '💊' },
  { key: 'hospital', name: 'Bệnh viện', form: 'compact', icon: '🏥' },
  { key: 'utility', name: 'Tiện ích', form: 'compact', icon: '📍' },
];

/* Ô riêng theo loại hình. tab: info | price | other. type: text | check | number | times */
const EXTRA_FIELDS = {
  sightseeing: [
    { key: 'visitHours', label: 'Thường mất thời gian', type: 'number', suffix: 'giờ', step: 0.5, tab: 'info' },
    { key: 'dressCode', label: 'Trang phục, quy định', type: 'text', long: true, tab: 'other' },
  ],
  fun: [
    { key: 'showTimes', label: 'Suất giờ cố định', type: 'times', tab: 'info' },
    { key: 'durationMinutes', label: 'Thời lượng', type: 'number', suffix: 'phút', tab: 'info' },
    { key: 'unlimitedDuration', label: 'Không giới hạn thời gian', type: 'check', tab: 'info' },
    { key: 'capacity', label: 'Sức chứa', type: 'text', tab: 'other' },
    { key: 'needBooking', label: 'Cần đặt trước', type: 'check', tab: 'other' },
  ],
  service: [
    { key: 'needBooking', label: 'Cần đặt trước', type: 'check', tab: 'other' },
    { key: 'onSite', label: 'Phục vụ tận nơi', type: 'check', tab: 'other' },
    { key: 'prepTime', label: 'Thời gian chuẩn bị', type: 'text', tab: 'other' },
    { key: 'deposit', label: 'Cọc / giấy tờ', type: 'text', tab: 'other' },
  ],
  shopping: [
    { key: 'shipping', label: 'Gửi hàng', type: 'check', tab: 'other' },
  ],
  stay: [
    { key: 'checkIn', label: 'Giờ nhận phòng', type: 'time', tab: 'info' },
    { key: 'checkOut', label: 'Giờ trả phòng', type: 'time', tab: 'info' },
    { key: 'frontDesk24h', label: 'Lễ tân 24h', type: 'check', tab: 'info' },
    { key: 'airConditioning', label: 'Máy lạnh', type: 'check', tab: 'other', group: 'Tiện nghi' },
    { key: 'kitchen', label: 'Bếp', type: 'check', tab: 'other', group: 'Tiện nghi' },
    { key: 'pickup', label: 'Đưa đón', type: 'check', tab: 'other', group: 'Tiện nghi' },
    { key: 'carParking', label: 'Chỗ đậu ô tô', type: 'check', tab: 'other', group: 'Tiện nghi' },
    { key: 'deposit', label: 'Cọc / giấy tờ', type: 'text', tab: 'other' },
  ],
  rental: [
    { key: 'documents', label: 'Giấy tờ', type: 'text', tab: 'other' },
    { key: 'deposit', label: 'Cọc', type: 'text', tab: 'other' },
    { key: 'delivery', label: 'Giao xe tận nơi', type: 'check', tab: 'other' },
    { key: 'helmet', label: 'Kèm mũ bảo hiểm', type: 'check', tab: 'other' },
    { key: 'raincoat', label: 'Kèm áo mưa', type: 'check', tab: 'other' },
    { key: 'fuel', label: 'Xăng xe', type: 'text', tab: 'other' },
  ],
  pharmacy: [
    { key: 'open24h', label: 'Mở khuya / 24h', type: 'check', tab: 'other' },
  ],
  hospital: [
    { key: 'emergency24h', label: 'Cấp cứu 24/7', type: 'check', tab: 'other' },
    { key: 'englishSpoken', label: 'Nói được tiếng Anh', type: 'check', tab: 'other' },
    { key: 'specialties', label: 'Chuyên khoa', type: 'text', long: true, tab: 'other' },
  ],
};

const AMENITIES = [
  { key: 'airConditioning', name: 'Máy lạnh' },
  { key: 'vegetarian', name: 'Có món chay' },
  { key: 'kidsPlay', name: 'Chỗ chơi trẻ em' },
  { key: 'restroom', name: 'Nhà vệ sinh' },
  { key: 'carParking', name: 'Chỗ đậu ô tô' },
  { key: 'openLate', name: 'Mở khuya' },
  { key: 'groups', name: 'Nhận khách đoàn' },
  { key: 'delivery', name: 'Ship hàng' },
];

const OPERATING_STATUS = [
  { key: 'open', name: 'Đang bán' },
  { key: 'paused', name: 'Tạm nghỉ' },
  { key: 'closed', name: 'Đóng cửa hẳn' },
];

const ARCHIVE_REASONS = [
  { key: 'temporarilyClosed', name: 'Tạm đóng cửa' },
  { key: 'declined', name: 'Từ chối hợp tác' },
  { key: 'other', name: 'Lý do khác' },
];

const PHOTO_SOURCES = [
  { key: 'self', name: 'Tự chụp' },
  { key: 'shop', name: 'Quán cho' },
  { key: 'web', name: 'Trên mạng' },
];

const DIRECTION_PHOTOS = [
  { key: 'front', name: 'Mặt tiền' },
  { key: 'entrance', name: 'Lối vào' },
  { key: 'oppositeSide', name: 'Bên trái đường' },
  { key: 'sameSide', name: 'Bên thuận đường' },
];

const WEEKDAYS = ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN'];

/* Mục chung có sẵn lúc đầu; thêm / sửa được trong khi dùng. */
const SEED_SUBCATEGORIES = {
  eat: ['Bún bò', 'Bánh khoái', 'Cơm hến', 'Bún hến', 'Nem lụi', 'Bánh bèo, nậm, lọc', 'Bánh canh', 'Bún thịt nướng', 'Cơm gà', 'Ăn chay'],
  drink: ['Cà phê', 'Cà phê muối', 'Chè', 'Trà', 'Đậu nành', 'Sinh tố, nước ép'],
  drinking: ['Ốc', 'Hải sản', 'Quán view sông', 'Quán vỉa hè', 'Lẩu, nướng'],
  sightseeing: ['Đại Nội, di tích', 'Lăng tẩm', 'Chùa', 'Nhà thờ', 'Bảo tàng', 'Làng nghề', 'Thiên nhiên'],
  fun: ['Thuyền rồng', 'Ca Huế', 'SUP, chèo thuyền', 'Khu vui chơi'],
  service: ['Thuê áo dài', 'Chụp ảnh', 'Spa, gội đầu', 'Giặt ủi'],
  shopping: ['Đặc sản', 'Chợ', 'Quà lưu niệm'],
  stay: ['Homestay', 'Khách sạn', 'Nhà nghỉ'],
  rental: ['Xe máy', 'Xe đạp', 'Ô tô'],
  grocery: ['Tạp hóa', 'Siêu thị', 'Chợ'],
  pharmacy: ['Hiệu thuốc'],
  hospital: ['Bệnh viện', 'Phòng khám'],
  utility: [['Cây xăng', '⛽'], ['ATM', '🏧'], ['Nhà vệ sinh', '🚻'], ['Sửa xe', '🔧']],
};
