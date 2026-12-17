package org.studbrowse
import android.app.Activity
import android.app.AlertDialog
import android.os.Bundle
import android.webkit.*
import android.widget.*
import android.net.Uri
import org.json.JSONObject
import java.net.URL
import java.net.HttpURLConnection
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import java.time.LocalDate
import java.net.URLEncoder
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import java.security.KeyStore
import javax.crypto.KeyGenerator
import javax.crypto.Cipher
import javax.crypto.spec.GCMParameterSpec
import android.util.Base64
import javax.crypto.SecretKeyFactory
import javax.crypto.spec.PBEKeySpec

class MainActivity : Activity() {
 private lateinit var web: WebView
 private lateinit var address: EditText
 private val prefs by lazy { getSharedPreferences("studbrowse", MODE_PRIVATE) }
 private fun credentialKey():javax.crypto.SecretKey {
  val ks=KeyStore.getInstance("AndroidKeyStore");ks.load(null)
  if(!ks.containsAlias("studbrowse")) {
   val gen=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore")
   gen.init(KeyGenParameterSpec.Builder("studbrowse",KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
    .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
   gen.generateKey()
  }
  return ks.getKey("studbrowse",null) as javax.crypto.SecretKey
 }
 private fun encrypt(value:String):String {
  val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.ENCRYPT_MODE,credentialKey())
  return Base64.encodeToString(c.iv+c.doFinal(value.toByteArray()),Base64.NO_WRAP)
 }
 private fun decrypt(value:String):String {
  return try{
   val b=Base64.decode(value,Base64.NO_WRAP)
   val c=Cipher.getInstance("AES/GCM/NoPadding");c.init(Cipher.DECRYPT_MODE,credentialKey(),GCMParameterSpec(128,b.copyOfRange(0,12)))
   String(c.doFinal(b.copyOfRange(12,b.size)))
  }catch(_:Exception){""}
 }
 private fun saveToken(token:String){prefs.edit().putString("token",encrypt(token)).apply()}
 private fun token()=decrypt(prefs.getString("token","") ?: "")
 private fun verifyPin(pin:String):Boolean {
  if(!pin.matches(Regex("[0-9]{6,12}")) || System.currentTimeMillis()<prefs.getLong("pinUntil",0))return false
  val existing=decrypt(prefs.getString("pin","") ?: "")
  val salt=if(existing.isEmpty())java.security.SecureRandom().generateSeed(16) else Base64.decode(existing.substringBefore(":"),Base64.NO_WRAP)
  val spec=PBEKeySpec(pin.toCharArray(),salt,120000,256)
  val hash=Base64.encodeToString(SecretKeyFactory.getInstance("PBKDF2WithHmacSHA256").generateSecret(spec).encoded,Base64.NO_WRAP)
  val value=Base64.encodeToString(salt,Base64.NO_WRAP)+":"+hash
  if(existing.isEmpty()){prefs.edit().putString("pin",encrypt(value)).apply();return true}
  if(!java.security.MessageDigest.isEqual(existing.toByteArray(),value.toByteArray())){
   val attempts=prefs.getInt("pinAttempts",0)+1
   prefs.edit().putInt("pinAttempts",attempts%5).putLong("pinUntil",if(attempts>=5)System.currentTimeMillis()+600000 else 0).apply()
   return false
  }
  prefs.edit().putInt("pinAttempts",0).apply();return true
 }
 @Volatile private var policy = JSONObject()
 @Volatile private var revoked=false
 private val handler=Handler(Looper.getMainLooper())
 private var lastTick=0L
 private var lastSync=0L
 private var domainSeconds=0
 private var currentDomain=""
 private fun exhausted():Boolean {
  val day=LocalDate.now().toString()
  if(prefs.getString("usageDay","")!=day)prefs.edit().putString("usageDay",day).putLong("usageMs",0).apply()
  return prefs.getLong("usageMs",0)>=policy.optInt("dailyMinutes",120).coerceIn(1,1440)*60000L
 }
 private val clock=object:Runnable {
  override fun run(){
   val now=SystemClock.elapsedRealtime()
   if(lastTick>0 && !exhausted() && currentDomain.isNotEmpty()){
    domainSeconds++
    if(domainSeconds>=60)flushDomain()
   }
   if(now-lastSync>=60000){lastSync=now;sync()}
   if(lastTick>0 && !exhausted())prefs.edit().putLong("usageMs",prefs.getLong("usageMs",0)+(now-lastTick).coerceIn(0,15000)).apply()
   lastTick=now
   if(::web.isInitialized)web.visibility=if(exhausted() || !prefs.contains("token") || revoked)android.view.View.GONE else android.view.View.VISIBLE
   handler.postDelayed(this,1000)
  }
 }
 private val categories = mapOf(
  "games" to listOf("roblox.com","poki.com","crazygames.com","itch.io","miniclip.com"),
  "ai" to listOf("chatgpt.com","openai.com","gemini.google.com","claude.ai","copilot.microsoft.com","perplexity.ai","character.ai"),
  "entertainment" to listOf("youtube.com","youtu.be","instagram.com","x.com","twitter.com","tiktok.com","twitch.tv","facebook.com","netflix.com"))
 private fun matches(h:String,d:String) = h==d || h.endsWith("."+d)
 private fun blocked(raw:String):Boolean {
  val u = try { Uri.parse(raw) } catch(e:Exception) { return true }
  if(u.scheme!="https" && u.scheme!="http") return true
  val h=u.host?.lowercase()?.trimEnd('.') ?: return true
  val grants=policy.optJSONArray("grants")
  if(grants!=null) for(i in 0 until grants.length()){
   val g=grants.optJSONObject(i) ?: continue
   if(g.optLong("expires")>System.currentTimeMillis() && matches(h,g.optString("domain")))return false
  }
  fun list(k:String):List<String> {val a=policy.optJSONArray(k) ?: return emptyList();return (0 until a.length()).map{a.optString(it)}}
  if(list("blocked").any{matches(h,it)}) return true
  if(policy.optBoolean("ai",true) && matches(h,"google.com") && (u.path?.startsWith("/search")==true || u.path?.startsWith("/aimode")==true))return true
  if(categories.any{(k,ds)->policy.optBoolean(k,true) && ds.any{matches(h,it)}})return true
  return policy.optBoolean("study",false) && list("allowed").none{matches(h,it)}
 }
 override fun onCreate(savedInstanceState:Bundle?) {
  super.onCreate(savedInstanceState)
  policy=try{JSONObject(prefs.getString("policy","{}")!!)}catch(e:Exception){JSONObject()}
  val root=LinearLayout(this);root.orientation=LinearLayout.VERTICAL
  val bar=LinearLayout(this);root.addView(bar)
  fun button(s:String,action:()->Unit){val b=Button(this);b.text=s;b.setOnClickListener{action()};bar.addView(b)}
  button("←"){if(web.canGoBack())web.goBack()}
  address=EditText(this);address.hint="Website address";address.setSingleLine();bar.addView(address,LinearLayout.LayoutParams(0,-2,1f))
  button("Go"){navigate(address.text.toString())}
  button("Search"){searchDialog()}
  button("Pair"){pairDialog()}
  web=WebView(this);root.addView(web,LinearLayout.LayoutParams(-1,0,1f))
  web.settings.javaScriptEnabled=true
  web.settings.domStorageEnabled=true
  web.settings.allowFileAccess=false
  web.settings.allowContentAccess=false
  web.settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
  web.webViewClient=object:WebViewClient(){
   override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest):Boolean {
    if(blocked(r.url.toString())){if(r.isForMainFrame)runOnUiThread{blockedDialog(r.url.toString())};return true}
    return false
   }
   override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse? {
    if(blocked(r.url.toString()))return WebResourceResponse("text/plain","UTF-8",403,"Blocked",emptyMap(),ByteArray(0).inputStream())
    return null
   }
   override fun onPageFinished(v:WebView,url:String){address.setText(url);flushDomain();currentDomain=Uri.parse(url).host ?: "";if(prefs.getBoolean("consent",false)) activity(currentDomain,0)}
  }
  setContentView(root);if(prefs.contains("token"))navigate("https://www.wikipedia.org") else web.visibility=android.view.View.GONE
  sync()
 }
 private fun navigate(s:String){if(!prefs.contains("token") || revoked){Toast.makeText(this,"Parent pairing required",Toast.LENGTH_LONG).show();return};if(exhausted()){Toast.makeText(this,"Daily browsing time finished",Toast.LENGTH_LONG).show();return};val u=if(s.contains("://"))s else "https://"+s;if(blocked(u))blockedDialog(u) else web.loadUrl(u)}
 private fun blockedDialog(url:String){
  val domain=Uri.parse(url).host ?: return
  if(prefs.getBoolean("consent",false))Thread{try{request("activity",JSONObject().put("domain",domain).put("blocked",true))}catch(_:Exception){}}.start()
  AlertDialog.Builder(this).setTitle("Blocked by parent").setMessage(domain)
   .setNegativeButton("Close",null).setPositiveButton("Request access"){_,_->
    Thread{try{request("requests",JSONObject().put("domain",domain));runOnUiThread{Toast.makeText(this,"Request sent",Toast.LENGTH_SHORT).show()}}
    catch(_:Exception){runOnUiThread{Toast.makeText(this,"Pair with a parent first",Toast.LENGTH_LONG).show()}}}.start()
   }.show()
 }
 private fun searchDialog(){
  val input=EditText(this);input.hint="Search words"
  AlertDialog.Builder(this).setTitle("Web search").setView(input).setNegativeButton("Cancel",null).setPositiveButton("Search"){_,_->
   val q=URLEncoder.encode(input.text.toString().take(200),"UTF-8")
   Thread{try{
    val results=request("search?q="+q).getJSONArray("results")
    val titles=(0 until results.length()).map{results.getJSONObject(it).optString("title")}.toTypedArray()
    runOnUiThread{AlertDialog.Builder(this).setTitle("Results").setItems(titles){_,i->navigate(results.getJSONObject(i).optString("url"))}.setNegativeButton("Close",null).show()}
   }catch(_:Exception){runOnUiThread{Toast.makeText(this,"Pair with a parent and configure search",Toast.LENGTH_LONG).show()}}}.start()
  }.show()
 }
 private fun request(path:String,body:JSONObject?=null):JSONObject {
  val c=URL(prefs.getString("server","")!!.trimEnd('/')+"/v1/"+path).openConnection() as HttpURLConnection
  c.connectTimeout=15000;c.readTimeout=30000
  c.setRequestProperty("Authorization","Bearer "+token())
  if(body!=null){c.requestMethod="POST";c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write(body.toString().toByteArray())}}
  return try{if(c.responseCode==401)throw SecurityException("Device revoked");if(c.responseCode !in 200..299)throw Exception("Server error");val text=c.inputStream.bufferedReader().use{it.readText()};if(text.isBlank())JSONObject() else JSONObject(text)}finally{c.disconnect()}
 }
 private fun sync(){if(prefs.contains("token"))Thread{try{val p=request("policy");revoked=false;policy=p;prefs.edit().putString("policy",p.toString()).apply()}catch(_:SecurityException){revoked=true}catch(_:Exception){}}.start()}
 private fun flushDomain(){if(domainSeconds>0 && currentDomain.isNotEmpty())activity(currentDomain,domainSeconds);domainSeconds=0}
 private fun activity(domain:String,seconds:Int){if(!prefs.getBoolean("consent",false))return;Thread{try{request("activity",JSONObject().put("domain",domain).put("blocked",false).put("durationSeconds",seconds))}catch(_:Exception){}}.start()}
 private fun pairDialog(){
  val box=LinearLayout(this);box.orientation=LinearLayout.VERTICAL
  val server=EditText(this);server.hint="HTTPS service address";box.addView(server)
  val code=EditText(this);code.hint="Pairing code";box.addView(code)
  val pin=EditText(this);pin.hint="Parent PIN (6–12 digits)";pin.inputType=android.text.InputType.TYPE_CLASS_NUMBER or android.text.InputType.TYPE_NUMBER_VARIATION_PASSWORD;box.addView(pin)
  val consent=CheckBox(this);consent.text="Parent consents to domain activity sharing";box.addView(consent)
  AlertDialog.Builder(this).setTitle("Parent pairing").setView(box).setNegativeButton("Cancel",null).setPositiveButton("Pair"){_,_->
   val base=server.text.toString().trim()
   if(!verifyPin(pin.text.toString())){Toast.makeText(this,"Invalid parent PIN",Toast.LENGTH_LONG).show();return@setPositiveButton}
   if(!base.startsWith("https://")){Toast.makeText(this,"HTTPS required",Toast.LENGTH_SHORT).show();return@setPositiveButton}
   prefs.edit().putString("server",base).apply()
   Thread{try{val r=request("pair",JSONObject().put("code",code.text.toString()).put("name","Android"));saveToken(r.getString("token"));prefs.edit().putBoolean("consent",consent.isChecked).apply();sync();runOnUiThread{navigate("https://www.wikipedia.org")}}catch(_:Exception){runOnUiThread{Toast.makeText(this,"Pairing failed",Toast.LENGTH_SHORT).show()}}}.start()
  }.show()
 }
 override fun onResume(){super.onResume();sync();lastTick=0;handler.post(clock)}
 override fun onPause(){handler.removeCallbacks(clock);flushDomain();lastTick=0;super.onPause()}
 override fun onDestroy(){web.destroy();super.onDestroy()}
}

