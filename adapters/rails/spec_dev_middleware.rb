# frozen_string_literal: true

require "net/http"
require "uri"

# Rack dev-only middleware that auto-starts `spec dev` and proxies /~spec/.
# Intended for development environments only (e.g. config/environments/development.rb).
class SpecDevMiddleware
  def initialize(app, root: Dir.pwd, base_path: "/~spec", port: 4121, auto_sync: true)
    @app = app
    @root = root.to_s
    @base_path = base_path.sub(%r{/+\z}, "")
    @port = Integer(port)
    @auto_sync = auto_sync
    @pid = nil
    @mutex = Mutex.new
  end

  def call(env)
    path = normalize_tilde(env["PATH_INFO"].to_s)
    if @base_path != "/~/spec" && (path == "/~/spec" || path.start_with?("/~/spec/"))
      rest = path == "/~/spec" ? "/" : path.sub(%r{\A/~/spec}, "")
      query = env["QUERY_STRING"].to_s
      loc = query.empty? ? "#{@base_path}#{rest}" : "#{@base_path}#{rest}?#{query}"
      return [301, { "location" => loc, "content-type" => "text/plain; charset=utf-8" }, [""]]
    end
    return @app.call(env) unless path == @base_path || path.start_with?("#{@base_path}/")

    ensure_server!
    proxy_request(env, path)
  rescue StandardError => e
    [502, { "content-type" => "text/plain; charset=utf-8" }, ["spec dev proxy unavailable: #{e.class}\n"]]
  end

  private

  def normalize_tilde(path)
    path.sub(%r{\A/%7[eE]}, "/~")
  end

  def spec_command
    vendored = File.join(@root, "vendor/spec/bin/spec")
    return [vendored] if File.executable?(vendored)

    ["spec"]
  end

  def ensure_server!
    return if server_alive?

    @mutex.synchronize do
      return if server_alive?

      args = [*spec_command, "dev", "--dir=#{@root}", "--base-path=#{@base_path}", "--port=#{@port}"]
      args << "--no-sync" unless @auto_sync
      @pid = Process.spawn(*args, out: File::NULL, err: File::NULL)
      Process.detach(@pid)
      30.times do
        return if server_alive?

        sleep 0.1
      end
    end
  end

  def server_alive?
    uri = URI("http://127.0.0.1:#{@port}/health")
    Net::HTTP.start(uri.host, uri.port, open_timeout: 0.3, read_timeout: 0.3) do |http|
      http.get(uri.request_uri).code == "200"
    end
  rescue StandardError
    false
  end

  def proxy_request(env, path)
    query = env["QUERY_STRING"].to_s
    target = query.empty? ? path : "#{path}?#{query}"
    method = env["REQUEST_METHOD"].to_s
    uri = URI("http://127.0.0.1:#{@port}#{target}")
    Net::HTTP.start(uri.host, uri.port, open_timeout: 2, read_timeout: 10) do |http|
      req_class = Net::HTTP.const_get(method.capitalize)
      req = req_class.new(uri.request_uri)
      env.each do |k, v|
        next unless k.start_with?("HTTP_")
        header = k.sub("HTTP_", "").split("_").map(&:capitalize).join("-")
        next if %w[Host Connection Content-Length].include?(header)
        req[header] = v
      end
      req["Host"] = env["HTTP_HOST"] if env["HTTP_HOST"]
      if %w[POST PUT PATCH].include?(method) && env["rack.input"]
        req["Content-Type"] = env["CONTENT_TYPE"] if env["CONTENT_TYPE"]
        req.body = env["rack.input"].read
        env["rack.input"].rewind if env["rack.input"].respond_to?(:rewind)
      end
      res = http.request(req)
      headers = {}
      res.each_header { |k, v| headers[k] = v unless %w[transfer-encoding connection].include?(k.downcase) }
      [res.code.to_i, headers, [res.body.to_s]]
    end
  end
end
