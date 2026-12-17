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

class MainActivity : Activity() {
 private lateinit var web: WebView
 private lateinit var address: EditText
 private val prefs by lazy { getSharedPreferences("studbrowse", MODE_PRIVATE) }
 @Volatile private var policy = JSONObject()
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
  button("Pair"){pairDialog()}
  web=WebView(this);root.addView(web,LinearLayout.LayoutParams(-1,0,1f))
  web.settings.javaScriptEnabled=true
  web.settings.domStorageEnabled=true
  web.settings.allowFileAccess=false
  web.settings.allowContentAccess=false
  web.settings.mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW
  web.webViewClient=object:WebViewClient(){
   override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest):Boolean {
    if(blocked(r.url.toString())){runOnUiThread{Toast.makeText(this@MainActivity,"Blocked by parent",Toast.LENGTH_SHORT).show()};return true}
    return false
   }
   override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse? {
    if(blocked(r.url.toString()))return WebResourceResponse("text/plain","UTF-8",403,"Blocked",emptyMap(),ByteArray(0).inputStream())
    return null
   }
   override fun onPageFinished(v:WebView,url:String){address.setText(url);if(prefs.getBoolean("consent",false)) activity(url)}
  }
  setContentView(root);navigate("https://www.wikipedia.org")
  sync()
 }
 private fun navigate(s:String){val u=if(s.contains("://"))s else "https://"+s;if(blocked(u))Toast.makeText(this,"Blocked by parent",Toast.LENGTH_SHORT).show() else web.loadUrl(u)}
 private fun request(path:String,body:JSONObject?=null):JSONObject {
  val c=URL(prefs.getString("server","")!!.trimEnd('/')+"/v1/"+path).openConnection() as HttpURLConnection
  c.connectTimeout=15000;c.readTimeout=30000
  c.setRequestProperty("Authorization","Bearer "+prefs.getString("token",""))
  if(body!=null){c.requestMethod="POST";c.doOutput=true;c.setRequestProperty("Content-Type","application/json");c.outputStream.use{it.write(body.toString().toByteArray())}}
  return try{if(c.responseCode !in 200..299)throw Exception("Server error");val text=c.inputStream.bufferedReader().use{it.readText()};if(text.isBlank())JSONObject() else JSONObject(text)}finally{c.disconnect()}
 }
 private fun sync(){if(prefs.contains("token"))Thread{try{val p=request("policy");policy=p;prefs.edit().putString("policy",p.toString()).apply()}catch(_:Exception){}}.start()}
 private fun activity(url:String){val h=Uri.parse(url).host ?: return;Thread{try{request("activity",JSONObject().put("domain",h).put("blocked",false))}catch(_:Exception){}}.start()}
 private fun pairDialog(){
  val box=LinearLayout(this);box.orientation=LinearLayout.VERTICAL
  val server=EditText(this);server.hint="HTTPS service address";box.addView(server)
  val code=EditText(this);code.hint="Pairing code";box.addView(code)
  val consent=CheckBox(this);consent.text="Parent consents to domain activity sharing";box.addView(consent)
  AlertDialog.Builder(this).setTitle("Parent pairing").setView(box).setNegativeButton("Cancel",null).setPositiveButton("Pair"){_,_->
   val base=server.text.toString().trim()
   if(!base.startsWith("https://")){Toast.makeText(this,"HTTPS required",Toast.LENGTH_SHORT).show();return@setPositiveButton}
   prefs.edit().putString("server",base).apply()
   Thread{try{val r=request("pair",JSONObject().put("code",code.text.toString()).put("name","Android"));prefs.edit().putString("token",r.getString("token")).putBoolean("consent",consent.isChecked).apply();sync()}catch(_:Exception){runOnUiThread{Toast.makeText(this,"Pairing failed",Toast.LENGTH_SHORT).show()}}}.start()
  }.show()
 }
 override fun onResume(){super.onResume();sync()}
 override fun onDestroy(){web.destroy();super.onDestroy()}
}
