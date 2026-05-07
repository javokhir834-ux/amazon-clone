import React, { useState } from 'react'; // # React va useState hook-larini chaqirish
import Sidebar from './components/Sidebar'; // # O'zbekcha Sidebar-ni ulash

// # 🛍️ HAQIQIY MUKAMMALLASHTIRILGAN MAHSULOTLAR BAZASI (Asl va chegirma narxlari bilan)
const PRODUCTS = [
  {
    id: 1,
    title: "iPhone 15 Pro, 256GB, Natural Titanium",
    originalPrice: 1399, // # Asl (ustidan chizilgan) narxi
    price: 1199, // # Sotilayotgan (chegirmali) narxi
    rating: 5,
    category: "Elektronika",
    brand: "Apple",
    gender: "Unisex",
    color: "Titanium",
    inStock: true,
    description: "Super Retina XDR displeyiga ega, kuchli A17 Pro chipli va ilg'or 48 MP kamerali Axborot asri mo'jizasi bo'lgan yangi iPhone 15 Pro. Aviatsiya darajasidagi titan korpus uni ham yengil, ham o'ta chidamli qiladi.",
    images: [
      "https://images.unsplash.com/photo-1695048133142-1a20484d2569?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1695048133100-bfd8916e7ef1?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1510557880182-3d4d3cba35a5?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1511707171634-5f897ff02aa9?auto=format&fit=crop&w=600&q=80"
    ]
  },
  {
    id: 2,
    title: "Sony WH-1000XM4 Shovqinni To'suvchi Simsiz Quloqchinlar",
    originalPrice: 349,
    price: 278,
    rating: 4,
    category: "Elektronika",
    brand: "Sony",
    gender: "Unisex",
    color: "Black",
    inStock: true,
    description: "Sanoatdagi yetakchi shovqinni to'suvchi (ANC) texnologiyasi, 30 soatlik batareya quvvati va o'ta qulay simsiz dizayn. Sony WH-1000XM4 musiqa tinglashda sizga ajoyib sifatni taqdim etadi.",
    images: [
      "https://images.unsplash.com/photo-1505740420928-5e560c06d30e?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1484704849700-f032a568e944?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1546435770-a3e426bf472b?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1583394838336-acd977736f90?auto=format&fit=crop&w=600&q=80"
    ]
  },
  {
    id: 3,
    title: "Ergonomik Simsiz O'yin Sichqonchasi (RGB chiroqlari bilan)",
    originalPrice: 49,
    price: 35,
    rating: 5,
    category: "Aksessuarlar",
    brand: "Razer",
    gender: "Unisex",
    color: "Black",
    inStock: false,
    description: "O'yinchilar uchun maxsus ishlab chiqilgan, qo'lga qulay o'tiruvchi ergonomik simsiz sichqoncha. RGB dinamik chiroqlari va yuqori aniqlikdagi sensor har bir harakatni aniq bajaradi.",
    images: [
      "https://images.unsplash.com/photo-1615663245857-ac93bb7c39e7?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1625842268584-8f329040ff31?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1629429408209-1f912961dbd8?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1615663245880-9930f36791e8?auto=format&fit=crop&w=600&q=80"
    ]
  },
  {
    id: 4,
    title: "Dasturchilar uchun Mexanik Klaviatura (Blue Switches)",
    originalPrice: 119,
    price: 89,
    rating: 3,
    category: "Aksessuarlar",
    brand: "Keychron",
    gender: "Unisex",
    color: "White",
    inStock: true,
    description: "Yoqimli bosilish ovoziga ega ko'k svitshli (Blue Switches) professional mexanik klaviatura. Dastur yozish va matn terish tezligingizni yangi bosqichga olib chiqadi.",
    images: [
      "https://images.unsplash.com/photo-1587829741301-dc798b83add3?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1595225476474-87563907a212?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1618384887929-16ec33fab9ef?auto=format&fit=crop&w=600&q=80",
      "https://images.unsplash.com/photo-1601445638532-3c6f6c3aa1d6?auto=format&fit=crop&w=600&q=80"
    ]
  }
];

function App() {
  const [productsList, setProductsList] = useState(PRODUCTS); // # Mahsulotlar davlati
  const [cart, setCart] = useState([]); // # Savat
  const [isCartOpen, setIsCartOpen] = useState(false); // # Savat oynasi
  const [isSidebarOpen, setIsSidebarOpen] = useState(false); // # Sidebar
  const [searchQuery, setSearchQuery] = useState(""); // # Qidiruv matni

  // # FILTRLAR UCHUN STATELAR
  const [selectedCategory, setSelectedCategory] = useState("Barchasi");
  const [selectedGender, setSelectedGender] = useState("Barchasi");
  const [selectedRating, setSelectedRating] = useState(0);
  const [selectedColor, setSelectedColor] = useState("Barchasi");
  const [selectedBrand, setSelectedBrand] = useState("Barchasi");
  const [onlyInStock, setOnlyInStock] = useState(false);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");

  // # Tanlangan mahsulot sahifasi va galereya indeksi
  const [selectedProduct, setSelectedProduct] = useState(null);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  // # Reytingni o'zgartirish
  const handleRatingChange = (productId, newRating) => {
    const updatedList = productsList.map(p => 
      p.id === productId ? { ...p, rating: newRating } : p
    );
    setProductsList(updatedList);
    if (selectedProduct && selectedProduct.id === productId) {
      setSelectedProduct({ ...selectedProduct, rating: newRating });
    }
  };

  // # Savatga qo'shish
  const addToCart = (product) => {
    const existingItem = cart.find(item => item.id === product.id);
    if (existingItem) {
      setCart(cart.map(item => 
        item.id === product.id ? { ...item, quantity: item.quantity + 1 } : item
      ));
    } else {
      setCart([...cart, { ...product, quantity: 1 }]);
    }
  };

  // # Savatda kamaytirish
  const decreaseQuantity = (productId) => {
    const existingItem = cart.find(item => item.id === productId);
    if (existingItem.quantity === 1) {
      setCart(cart.filter(item => item.id !== productId));
    } else {
      setCart(cart.map(item => 
        item.id === productId ? { ...item, quantity: item.quantity - 1 } : item
      ));
    }
  };

  // # Savatdan o'chirish
  const removeFromCart = (productId) => {
    setCart(cart.filter(item => item.id !== productId));
  };

  // # MULTI-FILTRLASH TIZIMI
  const filteredProducts = productsList.filter(product => {
    const matchesCategory = selectedCategory === "Barchasi" || product.category === selectedCategory;
    const matchesGender = selectedGender === "Barchasi" || product.gender === selectedGender;
    const matchesRating = product.rating >= selectedRating;
    const matchesColor = selectedColor === "Barchasi" || product.color === selectedColor;
    const matchesBrand = selectedBrand === "Barchasi" || product.brand === selectedBrand;
    const matchesStock = !onlyInStock || product.inStock;
    
    // # Narx oralig'i chegirmali (real) narx bo'yicha tekshiriladi
    const priceNumeric = product.price;
    const matchesMinPrice = minPrice === "" || priceNumeric >= parseFloat(minPrice);
    const matchesMaxPrice = maxPrice === "" || priceNumeric <= parseFloat(maxPrice);

    const matchesSearch = product.title.toLowerCase().includes(searchQuery.toLowerCase());
    
    return matchesCategory && matchesGender && matchesRating && matchesColor && matchesBrand && matchesStock && matchesMinPrice && matchesMaxPrice && matchesSearch;
  });

  const totalItemsCount = cart.reduce((sum, item) => sum + item.quantity, 0);
  const totalPrice = cart.reduce((sum, item) => sum + (item.price * item.quantity), 0);

  // # Barcha filtrlarni tozalash
  const clearAllFilters = () => {
    setSelectedCategory("Barchasi");
    setSelectedGender("Barchasi");
    setSelectedRating(0);
    setSelectedColor("Barchasi");
    setSelectedBrand("Barchasi");
    setOnlyInStock(false);
    setMinPrice("");
    setMaxPrice("");
    setSearchQuery("");
  };

  return (
    <div className="bg-gray-100 min-h-screen font-sans relative">
      
      {/* # Yon menyu (Sidebar) */}
      <Sidebar isOpen={isSidebarOpen} onClose={() => setIsSidebarOpen(false)} />

      {/* # AMAZON HEADER */}
      <header className="bg-amazon_blue text-white sticky top-0 z-40">
        <div className="flex items-center justify-between p-2 max-w-7xl mx-auto flex-wrap md:flex-nowrap">
          {/* # Logo */}
          <div 
            onClick={() => setSelectedProduct(null)} 
            className="flex items-center border border-transparent hover:border-white p-1 cursor-pointer rounded-sm m-1"
          >
            <span className="text-2xl font-bold tracking-tight">amazon</span>
            <span className="text-yellow-500 font-bold text-sm">.uz</span>
          </div>

          {/* # Qidiruv bar */}
          <div className="flex flex-grow items-center h-10 rounded-md bg-yellow-400 hover:bg-yellow-500 cursor-pointer mx-4 overflow-hidden order-3 md:order-none w-full md:w-auto mt-2 md:mt-0">
            <select 
              value={selectedCategory}
              onChange={(e) => setSelectedCategory(e.target.value)} 
              className="p-2 h-full bg-gray-100 text-gray-800 text-sm outline-none rounded-l-md border-r border-gray-300 cursor-pointer"
            >
              <option value="Barchasi">Barchasi</option>
              <option value="Elektronika">Elektronika</option>
              <option value="Aksessuarlar">Aksessuarlar</option>
            </select>
            <input 
              type="text" 
              placeholder="Amazon-dan qidirish..." 
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value);
                setSelectedProduct(null); 
              }} 
              className="p-2 h-full w-full flex-grow flex-shrink outline-none text-black px-4"
            />
            <button className="h-full px-6 bg-yellow-400 text-gray-800 font-bold hover:bg-yellow-500">🔍</button>
          </div>

          {/* # O'ng menyular */}
          <div className="flex items-center space-x-6 text-xs white-space-nowrap m-1">
            <div className="link cursor-pointer border border-transparent hover:border-white p-1 rounded-sm">
              <p className="text-gray-300">Salom, Tizimga kirish</p>
              <p className="font-extrabold md:text-sm">Hisob va Ro'yxatlar</p>
            </div>
            <div className="link cursor-pointer border border-transparent hover:border-white p-1 rounded-sm">
              <p className="text-gray-300">Qaytarishlar</p>
              <p className="font-extrabold md:text-sm">& Buyurtmalar</p>
            </div>
            {/* # Savat */}
            <div onClick={() => setIsCartOpen(true)} className="relative flex items-center link cursor-pointer border border-transparent hover:border-white p-1 rounded-sm">
              <span className="absolute -top-1 right-0 md:right-10 h-4 w-4 bg-yellow-400 text-center rounded-full text-black font-bold text-xs flex items-center justify-center">{totalItemsCount}</span>
              <span className="text-3xl">🛒</span>
              <p className="hidden md:inline font-extrabold md:text-sm mt-2 ml-1">Savatcha</p>
            </div>
          </div>
        </div>

        {/* # Sub-nav */}
        <div className="flex items-center space-x-3 p-2 pl-6 bg-amazon_blue-light text-white text-sm">
          <p onClick={() => setIsSidebarOpen(true)} className="link flex items-center cursor-pointer hover:underline font-semibold">☰ Barchasi</p>
          <p className="link cursor-pointer hover:underline">Bugungi chegirmalar</p>
          <p className="link cursor-pointer hover:underline">Mijozlarga xizmat ko'rsatish</p>
          <p className="link cursor-pointer hover:underline">Registry</p>
          <p className="link cursor-pointer hover:underline">Sotish</p>
        </div>
      </header>

      {/* # ASOSIY EKRAN KONTENTI */}
      <main className="max-w-7xl mx-auto px-4 py-6">
        
        {/* # JONLI SAHIFA SHARTI */}
        {selectedProduct ? (
          
          // # BATAFSIL MAHSULOT SAHIFASI
          <div className="bg-white p-6 rounded-md shadow-sm border border-gray-200 mt-4 animate-fade-in">
            <button 
              onClick={() => setSelectedProduct(null)} 
              className="text-sm text-blue-600 hover:underline mb-6 cursor-pointer flex items-center space-x-1"
            >
              <span>❮</span> <span>Natijalarga qaytish</span>
            </button>

            <div className="flex flex-col md:flex-row gap-10">
              
              {/* # GALEREYA (Slayder) */}
              <div className="w-full md:w-1/2 flex flex-col md:flex-row gap-4">
                <div className="flex md:flex-col gap-2 order-2 md:order-1 justify-center md:justify-start">
                  {selectedProduct.images.map((img, i) => (
                    <div 
                      key={i}
                      onMouseEnter={() => setActiveImageIndex(i)}
                      onClick={() => setActiveImageIndex(i)}
                      className={`w-14 h-14 border-2 rounded p-1 bg-white cursor-pointer transition-all duration-150 ${activeImageIndex === i ? 'border-orange-500 shadow-md' : 'border-gray-200 hover:border-orange-300'}`}
                    >
                      <img src={img} alt="" className="w-full h-full object-contain" />
                    </div>
                  ))}
                </div>

                <div className="flex-grow flex justify-center items-center bg-gray-50 p-6 rounded-lg border border-gray-100 order-1 md:order-2 h-96">
                  <img 
                    src={selectedProduct.images[activeImageIndex]}
                    alt={selectedProduct.title} 
                    className="max-h-full max-w-full object-contain transition-all duration-300"
                  />
                </div>
              </div>

              {/* # TAVSIF VA JONLI REYTING */}
              <div className="w-full md:w-1/2 flex flex-col justify-between">
                <div>
                  <h1 className="text-2xl font-bold text-gray-900 mb-2">{selectedProduct.title}</h1>
                  
                  {/* # Reyting bosish */}
                  <div className="flex items-center space-x-4 mb-4">
                    <div className="flex space-x-1">
                      {[1, 2, 3, 4, 5].map((star) => (
                        <span 
                          key={star}
                          onClick={() => handleRatingChange(selectedProduct.id, star)}
                          className={`text-2xl cursor-pointer transition-all duration-150 hover:scale-125 ${star <= selectedProduct.rating ? "text-yellow-500" : "text-gray-300"}`}
                        >
                          ★
                        </span>
                      ))}
                    </div>
                    <span className="text-xs text-gray-400">Teging va baholang! (Baho: <span className="font-bold text-gray-900">{selectedProduct.rating}★</span>)</span>
                  </div>

                  <hr className="my-4 border-gray-200" />

                  {/* # MUKAMMALLASHTIRILGAN NARX TIZIMI (Batafsil sahifada) */}
                  <div className="mb-4">
                    {/* # Chegirma foizi va joriy narx */}
                    <div className="flex items-center space-x-2">
                      <span className="text-red-600 text-2xl font-light">-{Math.round(((selectedProduct.originalPrice - selectedProduct.price) / selectedProduct.originalPrice) * 100)}%</span>
                      <span className="text-3xl font-extrabold text-gray-900">
                        <span className="text-sm font-normal align-top">$</span>{selectedProduct.price}
                      </span>
                    </div>
                    
                    {/* # Ustidan chizilgan eski narx va tejalgan summa */}
                    <div className="text-xs text-gray-500 mt-1">
                      Asl narxi: <span className="line-through">${selectedProduct.originalPrice}</span>
                    </div>
                    <div className="text-xs text-green-700 font-semibold mt-0.5">
                      Siz tejaysiz: ${selectedProduct.originalPrice - selectedProduct.price} (Tejash)
                    </div>
                  </div>

                  <div className="space-y-2 mb-4">
                    <p className="text-sm text-gray-700 font-bold">Brend: <span className="font-normal text-gray-600">{selectedProduct.brand}</span></p>
                    <p className="text-sm text-gray-700 font-bold">Rangi: <span className="font-normal text-gray-600">{selectedProduct.color}</span></p>
                    <p className="text-sm text-gray-700 font-bold">Holati: <span className={`font-bold ${selectedProduct.inStock ? "text-green-600" : "text-red-500"}`}>{selectedProduct.inStock ? "Omborda bor" : "Tugagan"}</span></p>
                  </div>

                  <div>
                    <h3 className="font-bold text-sm text-gray-800 mb-1">Ushbu mahsulot haqida:</h3>
                    <p className="text-sm text-gray-600 leading-relaxed">{selectedProduct.description}</p>
                  </div>
                </div>

                {/* # Savat tugmasi */}
                <div className="mt-8 border border-gray-300 p-4 rounded-lg bg-gray-50 w-full max-w-sm">
                  <div className="text-lg font-bold text-gray-900 mb-4">Jami: ${selectedProduct.price}</div>
                  <button 
                    onClick={() => {
                      if (!selectedProduct.inStock) {
                        alert("Ushbu mahsulot omborda qolmagan!");
                        return;
                      }
                      addToCart(selectedProduct);
                      alert("Mahsulot savatchaga qo'shildi!");
                    }} 
                    disabled={!selectedProduct.inStock}
                    className={`w-full p-3 rounded-md font-semibold text-sm cursor-pointer transition-all ${selectedProduct.inStock ? "bg-gradient-to-b from-yellow-200 to-yellow-400 border border-yellow-300 hover:from-yellow-300 active:from-yellow-500" : "bg-gray-300 border-gray-400 text-gray-500 cursor-not-allowed"}`}
                  >
                    {selectedProduct.inStock ? "Savatchaga qo'shish" : "Omborda yo'q"}
                  </button>
                </div>

              </div>
            </div>
          </div>

        ) : (
          
          // # ASOSIY RO'YXAT VA FILTRLAR
          <div className="flex flex-col md:flex-row gap-6 mt-4">
            
            {/* # CHAP TOMONDAGI FILTRLAR PANELI */}
            <div className="w-full md:w-64 bg-white p-5 rounded-md shadow-sm h-fit">
              <div className="flex justify-between items-center border-b pb-2 mb-4">
                <h2 className="text-lg font-bold text-gray-900">Filtrlar</h2>
                <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline cursor-pointer">Tozalash</button>
              </div>

              {/* # 1. Mavjudligi */}
              <div className="mb-6">
                <h3 className="font-bold text-sm text-gray-800 mb-2">Mavjudligi</h3>
                <label className="flex items-center space-x-2 text-sm text-gray-600 cursor-pointer">
                  <input 
                    type="checkbox" 
                    checked={onlyInStock} 
                    onChange={(e) => setOnlyInStock(e.target.checked)} 
                    className="accent-yellow-500 h-4 w-4" 
                  />
                  <span>Faqat omborda borlari</span>
                </label>
              </div>

              {/* # 2. Narxlar bo'yicha filtr */}
              <div className="mb-6">
                <h3 className="font-bold text-sm text-gray-800 mb-2">Narxi ($)</h3>
                <div className="flex items-center space-x-2">
                  <input 
                    type="number" 
                    placeholder="Min" 
                    value={minPrice}
                    onChange={(e) => setMinPrice(e.target.value)}
                    className="w-20 p-1.5 border rounded text-sm text-gray-700 outline-none focus:border-yellow-500" 
                  />
                  <span className="text-gray-400">-</span>
                  <input 
                    type="number" 
                    placeholder="Max" 
                    value={maxPrice}
                    onChange={(e) => setMaxPrice(e.target.value)}
                    className="w-20 p-1.5 border rounded text-sm text-gray-700 outline-none focus:border-yellow-500" 
                  />
                </div>
              </div>

              {/* # 3. Departament */}
              <div className="mb-6">
                <h3 className="font-bold text-sm text-gray-800 mb-2">Departament</h3>
                <ul className="space-y-1 text-sm text-gray-600">
                  <li onClick={() => setSelectedCategory("Barchasi")} className={`cursor-pointer hover:text-orange-500 ${selectedCategory === "Barchasi" ? "font-bold text-orange-500" : ""}`}>❯ Barchasi</li>
                  <li onClick={() => setSelectedCategory("Elektronika")} className={`cursor-pointer hover:text-orange-500 ${selectedCategory === "Elektronika" ? "font-bold text-orange-500" : ""}`}>❯ Elektronika</li>
                  <li onClick={() => setSelectedCategory("Aksessuarlar")} className={`cursor-pointer hover:text-orange-500 ${selectedCategory === "Aksessuarlar" ? "font-bold text-orange-500" : ""}`}>❯ Aksessuarlar</li>
                </ul>
              </div>

              {/* # 4. Brendlar */}
              <div className="mb-6">
                <h3 className="font-bold text-sm text-gray-800 mb-2">Brendlar</h3>
                <ul className="space-y-1 text-sm text-gray-600">
                  <li onClick={() => setSelectedBrand("Barchasi")} className={`cursor-pointer hover:text-orange-500 ${selectedBrand === "Barchasi" ? "font-bold text-orange-500" : ""}`}>❯ Barchasi</li>
                  <li onClick={() => setSelectedBrand("Apple")} className={`cursor-pointer hover:text-orange-500 ${selectedBrand === "Apple" ? "font-bold text-orange-500" : ""}`}>❯ Apple</li>
                  <li onClick={() => setSelectedBrand("Sony")} className={`cursor-pointer hover:text-orange-500 ${selectedBrand === "Sony" ? "font-bold text-orange-500" : ""}`}>❯ Sony</li>
                  <li onClick={() => setSelectedBrand("Razer")} className={`cursor-pointer hover:text-orange-500 ${selectedBrand === "Razer" ? "font-bold text-orange-500" : ""}`}>❯ Razer</li>
                  <li onClick={() => setSelectedBrand("Keychron")} className={`cursor-pointer hover:text-orange-500 ${selectedBrand === "Keychron" ? "font-bold text-orange-500" : ""}`}>❯ Keychron</li>
                </ul>
              </div>

              {/* # 5. Mijozlar sharhi */}
              <div className="mb-6">
                <h3 className="font-bold text-sm text-gray-800 mb-2">Mijozlar sharhi</h3>
                <ul className="space-y-2 text-sm text-gray-600">
                  <li onClick={() => setSelectedRating(4)} className="flex items-center space-x-1 cursor-pointer hover:text-orange-500">
                    <span className="text-yellow-500">⭐⭐⭐⭐⭐</span> <span className={selectedRating === 4 ? "font-bold text-orange-500" : ""}>& up</span>
                  </li>
                  <li onClick={() => setSelectedRating(3)} className="flex items-center space-x-1 cursor-pointer hover:text-orange-500">
                    <span className="text-yellow-500">⭐⭐⭐⭐⭐</span> <span className={selectedRating === 3 ? "font-bold text-orange-500" : ""}>& up</span>
                  </li>
                </ul>
              </div>

              {/* # 6. Ranglar */}
              <div>
                <h3 className="font-bold text-sm text-gray-800 mb-2">Ranglar</h3>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => setSelectedColor("Barchasi")} className={`px-2 py-1 text-xs border rounded-md cursor-pointer ${selectedColor === "Barchasi" ? "bg-yellow-100 border-yellow-500 font-bold" : "bg-gray-50"}`}>Barchasi</button>
                  <button onClick={() => setSelectedColor("Black")} className={`px-2 py-1 text-xs border rounded-md cursor-pointer ${selectedColor === "Black" ? "bg-yellow-100 border-yellow-500 font-bold" : "bg-gray-50"}`}>Black</button>
                  <button onClick={() => setSelectedColor("White")} className={`px-2 py-1 text-xs border rounded-md cursor-pointer ${selectedColor === "White" ? "bg-yellow-100 border-yellow-500 font-bold" : "bg-gray-50"}`}>White</button>
                  <button onClick={() => setSelectedColor("Titanium")} className={`px-2 py-1 text-xs border rounded-md cursor-pointer ${selectedColor === "Titanium" ? "bg-yellow-100 border-yellow-500 font-bold" : "bg-gray-50"}`}>Titanium</button>
                </div>
              </div>
            </div>

            {/* # O'NG TOMONDAGI MAHSULOTLAR RO'YXATI */}
            <div className="flex-grow">
              <div className="bg-white p-3 rounded-md shadow-sm mb-4 flex justify-between items-center text-sm text-gray-600">
                <p>Filtrlangan natijalar: <span className="font-bold text-gray-900">{filteredProducts.length} ta mahsulot</span></p>
                <button onClick={clearAllFilters} className="text-xs text-blue-600 hover:underline cursor-pointer">Barchasini tozalash</button>
              </div>

              {filteredProducts.length === 0 ? (
                <div className="bg-white p-10 rounded-md shadow-md text-center">
                  <p className="text-xl font-bold text-gray-600">Hech qanday mahsulot mos kelmadi 😕</p>
                  <p className="text-gray-400 mt-1">Filtr parametrlarini boshqacha qilib tekshiring.</p>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
                  {filteredProducts.map((product) => (
                    <div key={product.id} className="relative flex flex-col bg-white p-6 rounded-md shadow-sm border border-gray-100 hover:shadow-md transition-shadow duration-200">
                      
                      {/* # Omborda bor/yo'q yorlig'i */}
                      <span className={`absolute top-2 left-2 text-[10px] font-bold px-2 py-0.5 rounded ${product.inStock ? "bg-green-100 text-green-700" : "bg-red-100 text-red-700"}`}>
                        {product.inStock ? "Omborda bor" : "Tugagan"}
                      </span>

                      {/* # CHEGIRMA FOIZI YORLIG'I (Rasm ustida, o'ngda) */}
                      <span className="absolute top-2 right-2 bg-red-600 text-white text-[10px] font-bold px-2 py-0.5 rounded">
                        -{Math.round(((product.originalPrice - product.price) / product.originalPrice) * 100)}%
                      </span>
                      
                      <img 
                        onClick={() => {
                          setSelectedProduct(product);
                          setActiveImageIndex(0);
                        }} 
                        src={product.images[0]} 
                        alt={product.title} 
                        className="h-40 w-40 object-contain mx-auto my-4 cursor-pointer hover:scale-105 transition-transform duration-200" 
                      />
                      
                      <h4 
                        onClick={() => {
                          setSelectedProduct(product);
                          setActiveImageIndex(0);
                        }}
                        className="my-2 font-medium text-sm line-clamp-2 h-10 text-gray-800 cursor-pointer hover:text-orange-500"
                      >
                        {product.title}
                      </h4>
                      
                      <p className="text-xs text-gray-400 mb-2">Brend: {product.brand} | Rang: {product.color}</p>
                      <div className="flex text-yellow-500 mb-2">
                        {Array(product.rating).fill().map((_, i) => <span key={i}>⭐</span>)}
                      </div>

                      {/* # MUKAMMALLASHTIRILGAN NARX BLOKI (Katalogda) */}
                      <div className="mb-4 flex items-baseline space-x-2">
                        {/* # Joriy chegirmali narx */}
                        <span className="font-bold text-lg text-gray-900">
                          <span>$</span>{product.price}
                        </span>
                        {/* # Ustidan chizilgan eski asl narx */}
                        <span className="text-xs text-gray-400 line-through">
                          ${product.originalPrice}
                        </span>
                      </div>
                      
                      <button 
                        onClick={() => addToCart(product)} 
                        disabled={!product.inStock}
                        className={`mt-auto p-2 text-xs rounded-sm cursor-pointer transition-all ${product.inStock ? "bg-gradient-to-b from-yellow-200 to-yellow-400 border border-yellow-300 hover:from-yellow-300" : "bg-gray-200 border-gray-300 text-gray-400 cursor-not-allowed"}`}
                      >
                        {product.inStock ? "Savatchaga qo'shish" : "Tugagan"}
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

          </div>
        )}
      </main>

      {/* # SAVATCHA MODAL OYNASI */}
      {isCartOpen && (
        <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex justify-end">
          <div className="bg-white w-full max-w-md h-full p-6 flex flex-col shadow-2xl overflow-y-auto">
            <div className="flex justify-between items-center border-b pb-4 mb-4">
              <h2 className="text-xl font-extrabold text-amazon_blue">Sizning Savatchangiz</h2>
              <button onClick={() => setIsCartOpen(false)} className="text-2xl font-bold hover:text-red-500 cursor-pointer">✕</button>
            </div>
            <div className="flex-grow space-y-4">
              {cart.length === 0 ? (
                <div className="text-center py-10 text-gray-500"><p className="text-4xl mb-2">🛒</p><p>Savatchangiz bo'sh.</p></div>
              ) : (
                cart.map((item, index) => (
                  <div key={index} className="flex items-center space-x-4 border-b pb-4">
                    <img src={item.images[0]} alt={item.title} className="w-16 h-16 object-contain" />
                    <div className="flex-grow">
                      <h4 className="text-xs font-semibold line-clamp-2">{item.title}</h4>
                      <p className="font-bold text-sm mt-1">${item.price}</p>
                      <div className="flex items-center space-x-2 mt-2">
                        <button onClick={() => decreaseQuantity(item.id)} className="bg-gray-200 px-2 py-0.5 rounded text-xs font-bold hover:bg-gray-300 cursor-pointer">-</button>
                        <span className="text-xs font-bold">{item.quantity} ta</span>
                        <button onClick={() => addToCart(item)} className="bg-gray-200 px-2 py-0.5 rounded text-xs font-bold hover:bg-gray-300 cursor-pointer">+</button>
                      </div>
                    </div>
                    <button onClick={() => removeFromCart(item.id)} className="text-red-500 text-xs hover:underline cursor-pointer">O'chirish</button>
                  </div>
                ))
              )}
            </div>
            {cart.length > 0 && (
              <div className="border-t pt-4 mt-4">
                <div className="flex justify-between font-bold text-lg text-amazon_blue mb-4"><span>Jami summa:</span><span>${totalPrice}</span></div>
                <button onClick={() => alert("Buyurtmangiz qabul qilindi!")} className="w-full p-3 bg-yellow-400 hover:bg-yellow-500 text-black font-bold rounded-md shadow-md cursor-pointer text-center">Buyurtmani rasmiylashtirish</button>
              </div>
            )}
          </div>
        </div>
      )}

    </div>
  );
}

export default App;
