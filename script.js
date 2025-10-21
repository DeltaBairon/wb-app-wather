/* ---------- CONFIGURA: pon aquí la IP de tu ESP32 ---------- */
const ESP32_IP = "http://192.168.1.59"; // <- cambia a la IP real del ESP32

/* ---------- SELECTORES ---------- */
const inputCity = document.getElementById("city-input");
const btnSearch = document.getElementById("btn-search");
const btnRandom = document.getElementById("btn-random");
const btnSend = document.getElementById("btn-send");

const elCityName = document.getElementById("city-name");
const elTemp = document.getElementById("temp");
const elWeatherDesc = document.getElementById("weather-desc");
const elStatus = document.getElementById("status");

/* ---------- Estado actual (solo lo necesario) ---------- */
let current = {
  displayName: null,   // Nombre amigable de la ciudad devuelto por geocoding
  weatherShort: null,  // "Clear", "Rain", "Clouds", "Snow", "Fog", "Thunderstorm"
  tempC: null          // número (°C)
};

/* ---------- UTIL: mapear weathercode Open-Meteo a categoría corta ---------- */
function mapWeatherCodeToShort(code){
  // basico y robusto para enviar al ESP32
  if (code === 0) return "Clear";
  if (code === 1 || code === 2 || code === 3) return "Clouds";
  if (code === 45 || code === 48) return "Fog";
  if ((code >= 51 && code <= 67) || (code >= 80 && code <= 82)) return "Rain";
  if ((code >= 71 && code <= 77) || (code >= 85 && code <= 86)) return "Snow";
  if (code >= 95) return "Thunder";
  return "Unknown";
}

/* ---------- FUNCIONES PRINCIPALES ---------- */

// 1) Geocoding usando Nominatim (OpenStreetMap) — acepta cualquier texto de ciudad
async function geocodeCityRaw(query){
  const url = `https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(query)}`;
  const res = await fetch(url, { headers: { "Accept": "application/json" }});
  if (!res.ok) throw new Error(`Geocoding falló: ${res.status}`);
  const arr = await res.json();
  if (!arr || arr.length === 0) throw new Error("Ciudad no encontrada");
  const item = arr[0];
  return {
    displayName: item.display_name,
    lat: parseFloat(item.lat),
    lon: parseFloat(item.lon)
  };
}

// 2) Obtener clima actual desde Open-Meteo (no requiere API key)
async function getWeatherByLatLon(lat, lon){
  const url = `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}&current_weather=true`;
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Open-Meteo falló: ${res.status}`);
  const data = await res.json();
  if (!data.current_weather) throw new Error("No hay current_weather");
  return {
    temperature: data.current_weather.temperature,
    weathercode: data.current_weather.weathercode
  };
}

// 3) Obtener una ciudad aleatoria desde API pública (countriesnow)
async function getRandomCityFromAPI(){
  // llamamos la lista de países y ciudades (asegúrate conexión)
  const url = "https://countriesnow.space/api/v0.1/countries";
  const res = await fetch(url);
  if (!res.ok) throw new Error("No se pudo obtener lista de ciudades");
  const data = await res.json();
  if (!data || !data.data || !Array.isArray(data.data)) throw new Error("Formato inesperado de países");
  // elegir país y ciudad aleatoria
  const countryObj = data.data[Math.floor(Math.random() * data.data.length)];
  if (!countryObj.cities || countryObj.cities.length === 0) return `${countryObj.country}`;
  const city = countryObj.cities[Math.floor(Math.random() * countryObj.cities.length)];
  // devolvemos "Ciudad, País" para mejorar geocoding
  return `${city}, ${countryObj.country}`;
}

/* ---------- UI helpers ---------- */
function setStatus(text){
  elStatus.textContent = text;
}
function updateUIWithCurrent(){
  elCityName.textContent = current.displayName || "—";
  elTemp.textContent = current.tempC !== null ? `${current.tempC} °C` : "-- °C";
  elWeatherDesc.textContent = current.weatherShort || "—";
}

/* ---------- Flujo: buscar ciudad dada (manual) ---------- */
async function searchCityAndShow(query){
  try {
    setStatus("Buscando ciudad…");
    // geocode (acepta "Paris", "Paris, France", etc.)
    const geo = await geocodeCityRaw(query);
    setStatus(`Coordenadas: ${geo.lat.toFixed(3)}, ${geo.lon.toFixed(3)} — obteniendo clima…`);
    // clima
    const w = await getWeatherByLatLon(geo.lat, geo.lon);
    const temp = Math.round(w.temperature);
    const short = mapWeatherCodeToShort(w.weathercode);

    // actualizar estado y UI
    current.displayName = geo.displayName;
    current.tempC = temp;
    current.weatherShort = short;
    updateUIWithCurrent();
    setStatus("Listo ✅");
  } catch (err){
    console.error(err);
    setStatus("Error: " + (err.message || err));
  }
}

/* ---------- Flujo: ciudad aleatoria ---------- */
async function randomCityFlow(){
  try {
    setStatus("Obteniendo ciudad aleatoria…");
    const randomCity = await getRandomCityFromAPI(); // e.g. "Medellín, Colombia"
    await searchCityAndShow(randomCity);
  } catch (err){
    console.error(err);
    setStatus("Error al tomar ciudad aleatoria");
  }
}

/* ---------- Enviar al ESP32 (solo city, weather, temp) ---------- */
async function sendToESP32(){
  if (!current.displayName || current.tempC === null || !current.weatherShort){
    alert("Primero busca una ciudad válida.");
    return;
  }
  try {
    setStatus("Enviando al ESP32…");
    const url = `${ESP32_IP}/update?city=${encodeURIComponent(current.displayName)}&weather=${encodeURIComponent(current.weatherShort)}&temp=${encodeURIComponent(current.tempC)}`;
    const res = await fetch(url, { method: "GET" });
    if (!res.ok) {
      throw new Error(`ESP32 respondió ${res.status}`);
    }
    const text = await res.text(); // por ejemplo "OK"
    setStatus(`ESP32: ${res.status} ${text || ""}`);
    alert(`Enviado ✅\n${current.displayName}\n${current.weatherShort}\n${current.tempC} °C`);
  } catch (err){
    console.error(err);
    setStatus("Error al enviar al ESP32: " + (err.message || err));
    alert("Error al conectar con ESP32. Revisa que la IP sea correcta y que el ESP32 responda /update");
  }
}

/* ---------- Eventos UI ---------- */
btnSearch.addEventListener("click", () => {
  const q = inputCity.value.trim();
  if (!q) return alert("Escribe una ciudad (ej.: Medellín, Colombia)");
  searchCityAndShow(q);
});
btnRandom.addEventListener("click", randomCityFlow);
btnSend.addEventListener("click", sendToESP32);

/* ---------- Auto-cargar: intentar con contenido del input (si hay) o no hacer nada ---------- */
window.addEventListener("load", () => {
  // si existe texto previo en el input, buscarlo; si no, dejar listo
  if (inputCity.value.trim()) {
    searchCityAndShow(inputCity.value.trim());
  } else {
    setStatus("Listo — escribe una ciudad o usa ‘Ciudad aleatoria’");
  }
});
