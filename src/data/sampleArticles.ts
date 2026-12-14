import type { Article, PronunciationRule, ReaderPreferences } from '../types/reader';

export const DEFAULT_PRONUNCIATION_RULES: PronunciationRule[] = [
  {
    id: 'rule-tphcm',
    pattern: 'TP.HCM',
    replacement: 'Thành phố Hồ Chí Minh',
    isRegex: false,
    caseSensitive: false,
    enabled: true,
    note: 'Mở rộng viết tắt địa danh phổ biến',
  },
  {
    id: 'rule-ai',
    pattern: 'AI',
    replacement: 'Ây Ai',
    isRegex: false,
    caseSensitive: true,
    enabled: true,
    note: 'Phát âm tự nhiên chữ viết tắt tiếng Anh',
  },
  {
    id: 'rule-vnd',
    pattern: 'VNĐ',
    replacement: 'Việt Nam đồng',
    isRegex: false,
    caseSensitive: false,
    enabled: true,
    note: 'Đọc rõ đơn vị tiền tệ',
  },
  {
    id: 'rule-kmh',
    pattern: 'km/h',
    replacement: 'ki lô mét trên giờ',
    isRegex: false,
    caseSensitive: false,
    enabled: true,
    note: 'Đọc đúng đơn vị tốc độ',
  },
  {
    id: 'rule-ts',
    pattern: 'TS.',
    replacement: 'Tiến sĩ',
    isRegex: false,
    caseSensitive: true,
    enabled: true,
    note: 'Đọc học vị Tiến sĩ',
  },
];

export const DEFAULT_PREFERENCES: ReaderPreferences = {
  voiceId: 'mai-linh',
  engine: 'offline-clone',
  offlineModelId: 'vi_VN-vais1000-medium',
  rate: 1.0,
  pitch: 1.0,
  volume: 1.0,
  theme: 'light',
  font: 'serif',
  fontSize: 19,
  lineHeight: 1.75,
  autoScroll: true,
  filters: {
    skipUrls: true,
    skipCitations: true,
    skipParentheses: false,
    pauseBetweenSentencesMs: 250,
  },
};

export const SAMPLE_ARTICLES: Article[] = [
  {
    id: 'art-1',
    title: 'Nghệ thuật đọc chậm trong kỷ nguyên thông tin nhanh',
    source: 'Tạp chí Suy Ngẫm',
    category: 'Kỹ năng',
    createdAt: Date.now() - 1000 * 60 * 60 * 24 * 2,
    updatedAt: Date.now() - 1000 * 60 * 60 * 24 * 2,
    currentSentenceIndex: 0,
    isFavorite: true,
    isCompleted: false,
    content: `Giữa dòng chảy cuồn cuộn của tin tức ngắn và video vài chục giây, khả năng lắng nghe một bài viết dài trọn vẹn đang trở thành một lợi thế quý giá. Khi đôi mắt đã mỏi sau tám giờ nhìn màn hình máy tính, việc chuyển sang chế độ nghe giúp tâm trí vẫn tiếp thu tri thức mà cơ thể được nghỉ ngơi.

Nhiều người tại TP.HCM và Hà Nội đã hình thành thói quen nghe sách nói hoặc bài báo chuyên sâu trên đường đi làm. Chỉ với tốc độ đọc 1.25x, bạn có thể hoàn thành một bài phân tích dài 2.000 chữ chỉ trong hơn mười phút di chuyển.

Theo TS. Nguyễn Minh Anh [1], việc nghe văn bản kết hợp theo dõi dòng chữ được tô sáng giúp tăng khả năng ghi nhớ lên đến 35% so với việc chỉ đọc lướt thông thường. Đặc biệt, khi thay đổi linh hoạt giữa giọng miền Bắc và miền Nam, người nghe tránh được cảm giác đơn điệu và dễ tập trung hơn vào nội dung cốt lõi.

Hãy thử nhấp vào bất kỳ câu nào trong đoạn văn này để nghe từ vị trí đó, hoặc quét chuột chọn một cụm từ bất kỳ để trải nghiệm tính năng đọc nhanh giống như tiện ích mở rộng trên trình duyệt.`,
  },
  {
    id: 'art-2',
    title: 'Trí tuệ nhân tạo AI và bước tiến của tổng hợp giọng nói tiếng Việt',
    source: 'Nhịp Sống Công Nghệ',
    category: 'Công nghệ',
    createdAt: Date.now() - 1000 * 60 * 60 * 24,
    updatedAt: Date.now() - 1000 * 60 * 60 * 24,
    currentSentenceIndex: 0,
    isFavorite: false,
    isCompleted: false,
    content: `Tiếng Việt là một ngôn ngữ giàu thanh điệu với sáu dấu thanh tinh tế: ngang, huyền, sắc, hỏi, ngã, nặng. Chỉ cần sai một độ cao nhỏ ở nguyên âm, ý nghĩa của cả câu có thể thay đổi hoàn toàn.

Trong suốt nhiều năm, các hệ thống đọc văn bản tự động thường gặp khó khăn với ngữ điệu ngắt nghỉ tự nhiên. Giọng máy hay bị đều đều, thiếu cảm xúc và thường đọc sai các từ viết tắt như VNĐ, km/h hay tên riêng nước ngoài.

Ngày nay, thế hệ mô hình ngôn ngữ đa phương thức mới đã thay đổi cuộc chơi. Hệ thống có thể phân tích ngữ cảnh cả đoạn văn trước khi phát âm, nhờ vậy phân biệt được khi nào cần nhấn giọng ở câu hỏi, khi nào cần hạ nhịp ở cuối đoạn tự sự. Kết hợp cùng bộ lọc từ điển sửa phát âm, người dùng hoàn toàn làm chủ được cách máy đọc từng thuật ngữ chuyên ngành.`,
  },
  {
    id: 'art-3',
    title: 'Sài Gòn những buổi sớm mai qua ô cửa toa tàu',
    source: 'Tuyển tập Tản văn Việt',
    category: 'Văn học',
    createdAt: Date.now() - 1000 * 60 * 60 * 5,
    updatedAt: Date.now() - 1000 * 60 * 60 * 5,
    currentSentenceIndex: 0,
    isFavorite: true,
    isCompleted: false,
    content: `Sáu giờ sáng, nắng mới chỉ vừa kịp dát một lớp vàng mỏng lên mái ngói cũ và những tán me xanh mướt dọc đại lộ. Thành phố thức dậy bằng tiếng rao trầm bổng, mùi cà phê phin rang mộc thoang thoảng từ góc hẻm nhỏ.

Trên chuyến tàu sớm, những hành khách ngồi lặng yên bên ô cửa kính. Người tranh thủ xem lại ghi chú công việc, người đeo tai nghe chìm vào một chương truyện còn dang dở từ tối qua.

Không cần vội vã, từng trang chữ cứ thế trôi qua êm đềm như chính nhịp sống chậm rãi hiếm hoi của buổi ban mai. Một câu văn đẹp đôi khi không nằm ở từ ngữ hoa mỹ, mà nằm ở khoảnh khắc nó chạm đúng vào nỗi nhớ bình dị của người nghe.`,
  },
];
