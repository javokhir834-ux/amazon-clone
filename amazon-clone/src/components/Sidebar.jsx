import React from 'react'; // # React kutubxonasini chaqirish

// # Sidebar komponenti: isOpen (ochiq/yopiqligi) va onClose (yopish funksiyasi) qabul qiladi
function Sidebar({ isOpen, onClose }) {
  if (!isOpen) return null; // # Agar yopiq bo'lsa, hech narsa ko'rsatmaydi

  return (
    // # fixed inset-0: butun ekranni qoplash | z-50: hamma narsadan tepada turishi uchun
    <div className="fixed inset-0 z-50 flex">
      
      {/* # ORQA FON (Xiralashtiruvchi qism): Bosilganda menyu yopiladi */}
      <div 
        onClick={onClose} 
        className="fixed inset-0 bg-black bg-opacity-80 transition-opacity"
      />

      {/* # MENYU PANELI: Chapdan o'ngga qarab ochiladi */}
      <div className="relative flex flex-col w-full max-w-sm bg-white h-full shadow-2xl z-10 overflow-y-auto">
        
        {/* # 1. PROFILE HEADER (Tepadagi ko'k qism) */}
        {/* # "Hello, sign in" -> "Salom, tizimga kiring" deb o'zgartirildi */}
        <div className="bg-amazon_blue-light text-white p-4 flex items-center space-x-3 font-bold text-lg">
          <div className="w-8 h-8 rounded-full bg-gray-300 flex items-center justify-center text-amazon_blue text-xl">
            👤
          </div>
          <span>Salom, tizimga kiring</span>
        </div>

        {/* # 2. MENYU RO'YXATLARI */}
        <div className="p-4 space-y-6 text-sm text-gray-800">
          
          {/* # Bo'lim: Raqamli kontent va qurilmalar */}
          {/* # "Digital Content & Devices" -> "Raqamli tarkib va qurilmalar" */}
          <div>
            <h3 className="font-extrabold text-black text-base mb-3">Raqamli tarkib va qurilmalar</h3>
            <ul className="space-y-4">
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Prime Video (Kinolar)</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Amazon Music (Musiqa)</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Kindle Elektron kitoblar</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Amazon ilovalar do'koni</span> <span className="text-gray-400">❯</span>
              </li>
            </ul>
          </div>

          <hr className="border-gray-200" />

          {/* # Bo'lim: Bo'limlar bo'yicha xarid qilish */}
          {/* # "Shop by Department" -> "Bo'limlar bo'yicha xaridlar" */}
          <div>
            <h3 className="font-extrabold text-black text-base mb-3">Bo'limlar bo'yicha xaridlar</h3>
            <ul className="space-y-4">
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Elektronika</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Kompyuterlar</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>Aqlli uy tizimlari</span> <span className="text-gray-400">❯</span>
              </li>
              <li className="flex justify-between items-center cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>San'at va hunarmandchilik</span> <span className="text-gray-400">❯</span>
              </li>
            </ul>
          </div>

          <hr className="border-gray-200" />

          {/* # Bo'lim: Yordam va sozlamalar */}
          {/* # "Help & Settings" -> "Yordam va sozlamalar" */}
          <div>
            <h3 className="font-extrabold text-black text-base mb-3">Yordam va sozlamalar</h3>
            <ul className="space-y-4">
              <li className="cursor-pointer hover:bg-gray-100 p-1 rounded">Sizning hisobingiz</li>
              <li className="flex items-center space-x-2 cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>🌐 O'zbekcha (UZ)</span>
              </li>
              <li className="flex items-center space-x-2 cursor-pointer hover:bg-gray-100 p-1 rounded">
                <span>🇺🇿 O'zbekiston</span>
              </li>
              <li className="cursor-pointer hover:bg-gray-100 p-1 rounded">Mijozlarni qo'llab-quvvatlash</li>
              <li className="cursor-pointer hover:bg-gray-100 p-1 rounded">Tizimga kirish</li>
            </ul>
          </div>

        </div>

      </div>

      {/* # YOPISH TUGMASI (X): Menyu yonida chiqib turadi */}
      <button 
        onClick={onClose}
        className="text-white text-3xl font-bold absolute top-4 left-[390px] z-20 hover:text-gray-300 focus:outline-none cursor-pointer"
      >
        ✕
      </button>

    </div>
  );
}

export default Sidebar;